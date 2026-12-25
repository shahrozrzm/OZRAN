import "server-only";
import { db } from "./db";
import { rpc } from "./rpc";
import { feeTreasuries } from "./fees";
import { readSwap, saveSwapReceipt, saveTrade } from "./swap-records";
import { clearAlert, raiseAlert } from "@/lib/ops/alerts";
import { publicEnv, type NetworkId } from "@/lib/env";
import { LAUNCHPAD_PROGRAM_ID } from "@/lib/launchpad/program";
import { feeTransferLamports, type SwapTx } from "@/lib/trade/record";
import { MIN_FEE_LAMPORTS } from "@/lib/trade/swap-fee";

/**
 * No fee without a receipt (CR-07). The page asks for one after each swap, but it can be closed before that. Once per
 * monitor run this lists the transactions that reached each fee wallet since the last run and looks at those without a
 * receipt:
 * - a swap with an OZRAN fee gets its receipt, and a linked wallet also its trade history;
 * - a token creation is recorded by reconcileCreations; if there is still no receipt after `giveUpMs`, an alert says so;
 * - trades on launch curves are recorded by the curve indexer, and any other transfer is not a fee.
 * Reads the chain only. With nothing new it costs one call per wallet.
 */
export const FEE_SCAN = { perRun: 6, firstLookMs: 24 * 3_600_000, giveUpMs: 2 * 3_600_000, silentMs: 24 * 3_600_000, page: 1_000, maxPages: 3 } as const;
const STATE_KEY = "fees.scan";
/** `until`: everything up to this transaction is settled. `failingSince`: the wallet could not be read since then. */
type Place = { until?: string; failingSince?: number };
type Sig = { signature: string; err: unknown; blockTime: number | null };

export async function scanFeeWallets(now = Date.now()) {
  const report = { wallets: 0, looked: 0, receipts: 0, waiting: 0, alerts: 0, errors: 0 };
  const state = ((await db.systemSetting.findUnique({ where: { key: STATE_KEY } }))?.value ?? {}) as Record<string, Place>;
  const before = JSON.stringify(state);
  for (const network of (publicEnv.mainnetEnabled ? ["devnet", "mainnet"] : ["devnet"]) as NetworkId[]) {
    for (const wallet of await feeTreasuries(network)) {
      report.wallets++;
      const key = `${network}:${wallet}`;
      const place = state[key] ?? {};
      try {
        const until = await scanWallet(network, wallet, place.until, now, report);
        if (until) state[key] = { until };
        else delete state[key];
        if (place.failingSince) await clearAlert(`fee-scan:${key}`);
      } catch (e) {
        // The next run starts at the same place; a wallet that stays unreadable for a day is told to staff.
        report.errors++;
        console.error("[fee-scan] failed", network, wallet, (e as Error).message);
        const failingSince = place.failingSince ?? now;
        state[key] = { ...place, failingSince };
        if (now - failingSince > FEE_SCAN.silentMs) await raiseAlert({ fingerprint: `fee-scan:${key}`, severity: network === "mainnet" ? "warning" : "info", category: "treasury", title: `Fee wallet not checked for a day (${network})`, detail: "Payments to it may be without a receipt until it can be read again.", reference: wallet });
      }
    }
  }
  if (JSON.stringify(state) !== before) await db.systemSetting.upsert({ where: { key: STATE_KEY }, create: { key: STATE_KEY, value: state }, update: { value: state } });
  return report;
}

/** Returns the transaction up to which everything is settled, or undefined for a wallet without transactions. */
async function scanWallet(network: NetworkId, wallet: string, cursor: string | undefined, now: number, report: { looked: number; receipts: number; waiting: number; alerts: number }) {
  const listed: Sig[] = []; // newest first
  for (let page = 0; page < (cursor ? FEE_SCAN.maxPages : 1); page++) {
    const sigs = await rpc<Sig[]>(network, "getSignaturesForAddress", [wallet, { limit: FEE_SCAN.page, commitment: "finalized", ...(cursor && { until: cursor }), ...(page && { before: listed[listed.length - 1].signature }) }]);
    listed.push(...sigs);
    if (sigs.length < FEE_SCAN.page) break;
  }
  if (!listed.length) return cursor;
  // The first run ever starts a day back, not at the beginning of the wallet's history.
  const due = listed.filter((s) => !s.err && (cursor || (s.blockTime ?? 0) * 1000 >= now - FEE_SCAN.firstLookMs)).reverse();
  const have = new Set(due.length ? (await db.feeReceipt.findMany({ where: { network, signature: { in: due.map((s) => s.signature) } }, select: { signature: true } })).map((r) => r.signature) : []);
  let settled = cursor;
  let open = false; // something older is still waiting: the place stays before it
  for (const s of due) {
    if (!have.has(s.signature)) {
      if (report.looked >= FEE_SCAN.perRun) return settled;
      report.looked++;
      const result = await settle(network, wallet, s, now);
      if (result !== "none") report[result]++;
      open ||= result === "waiting";
    }
    if (!open) settled = s.signature;
  }
  return open ? settled : listed[0].signature;
}

async function settle(network: NetworkId, wallet: string, s: Sig, now: number): Promise<"none" | "receipts" | "waiting" | "alerts"> {
  const late = now - (s.blockTime ?? 0) * 1000 > FEE_SCAN.giveUpMs;
  const alert = async (detail: string) => {
    // Test SOL has no value: listed for staff, without a message.
    await raiseAlert({ fingerprint: `fee-unrecorded:${s.signature}`, severity: network === "mainnet" ? "warning" : "info", category: "treasury", title: `Fee arrived without a record (${network})`, detail, reference: s.signature });
    return "alerts" as const;
  };
  const tx = await rpc<SwapTx | null>(network, "getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "finalized" }]);
  if (!tx) return late ? alert("The network no longer returns this transaction to the fee wallet, so it could not be checked.") : "waiting";
  const { instructions, accountKeys } = tx.transaction.message;
  if (instructions.some((i) => i.programId === LAUNCHPAD_PROGRAM_ID)) return "none";
  const swap = await readSwap(network, s.signature, tx);
  if (swap) {
    if (!swap.fee) return "none";
    const owner = await db.wallet.findUnique({ where: { address: swap.payer }, select: { userId: true } });
    // The history first: once the receipt exists, this transaction is not looked at again.
    if (owner) await saveTrade(swap, owner.userId).catch((e: { code?: string }) => { if (e.code !== "P2002") throw e; });
    return (await saveSwapReceipt(swap)) ? "receipts" : "none";
  }
  const paid = feeTransferLamports(tx, accountKeys[0].pubkey, wallet);
  if (paid < MIN_FEE_LAMPORTS || !instructions.some((i) => i.parsed?.type?.startsWith("initializeMint"))) return "none";
  return late ? alert(`${Number(paid) / 1e9} SOL came with a token creation that OZRAN has no record of.`) : "waiting";
}
