import "server-only";
/**
 * Bonding-curve indexer. The chain is the source of truth: curve and lock rows are copied from program accounts, and
 * trades from the program's own events in confirmed, successful transactions (parseEventsFromLogs ignores anything
 * written by other programs). Nothing a client sends is trusted beyond a transaction signature to look up.
 *
 * Costs nothing extra: it uses the app's configured RPC (free public endpoints by default) and the existing database.
 */
import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { db } from "./db";
import { onceMore } from "./db-errors";
import { rpc } from "./rpc";
import { cached } from "@/lib/market/cache";
import { decodeMetadata, metadataPda } from "@/lib/solana/metaplex";
import { LAUNCHPAD_PROGRAM_ID } from "@/lib/launchpad/program";
import {
  CURVE_ACCOUNT, CURVE_SIZE, TOKEN_LOCK_SIZE, decodeCurve, decodeTokenLock, parseEventsFromLogs, type CurveEvent, type CurveState, type TokenLockState,
} from "@/lib/launchpad/curve";
import { phaseFor, type CurvePhase } from "@/lib/launchpad/curve-phase";
import type { NetworkId } from "@/lib/env";
import { emitEvent } from "./webhooks";
import { isFeeTreasury } from "./fees";
import { recordFee } from "./fee-receipts";
import { solChange } from "@/lib/treasury";

type RawAcc = { data: [string, string]; owner: string; lamports: number };
const s = (v: bigint) => v.toString();
const date = (sec: number) => new Date(sec * 1000);

export async function readCurve(network: NetworkId, address: string): Promise<CurveState | null> {
  const r = await rpc<{ value: RawAcc | null }>(network, "getAccountInfo", [address, { encoding: "base64", commitment: "confirmed" }]);
  if (!r.value || r.value.owner !== LAUNCHPAD_PROGRAM_ID) return null;
  return decodeCurve(new PublicKey(address), Buffer.from(r.value.data[0], "base64"));
}

export async function readLock(network: NetworkId, address: string): Promise<TokenLockState | null> {
  const r = await rpc<{ value: RawAcc | null }>(network, "getAccountInfo", [address, { encoding: "base64", commitment: "confirmed" }]);
  if (!r.value || r.value.owner !== LAUNCHPAD_PROGRAM_ID) return null;
  return decodeTokenLock(new PublicKey(address), Buffer.from(r.value.data[0], "base64"));
}

/** Name and symbol: from an OZRAN-created token if we have it, else from the Metaplex metadata account (no URI fetch). */
async function tokenLabel(network: NetworkId, mint: string) {
  const t = await db.token.findUnique({ where: { mint_network: { mint, network } }, select: { name: true, symbol: true, decimals: true, metadata: { select: { image: true, removedAt: true } } } });
  // Staff removed this token's content (content-reports.ts): a later launch of it stays out of the lists as well.
  if (t) return { tokenName: t.name, tokenSymbol: t.symbol, imageUrl: t.metadata?.image ?? null, decimals: t.decimals, hidden: !!t.metadata?.removedAt };
  const [md, mi] = await Promise.all([
    rpc<{ value: RawAcc | null }>(network, "getAccountInfo", [metadataPda(new PublicKey(mint)).toBase58(), { encoding: "base64" }]).catch(() => null),
    rpc<{ value: { data: { parsed?: { info?: { decimals?: number } } } } | null }>(network, "getAccountInfo", [mint, { encoding: "jsonParsed" }]).catch(() => null),
  ]);
  let label = { tokenName: null as string | null, tokenSymbol: null as string | null };
  if (md?.value) {
    try {
      const d = decodeMetadata(Buffer.from(md.value.data[0], "base64"));
      label = { tokenName: d.name.slice(0, 64) || null, tokenSymbol: d.symbol.slice(0, 16) || null };
    } catch { /* not metadata */ }
  }
  return { ...label, imageUrl: null, decimals: mi?.value?.data.parsed?.info?.decimals ?? 6 };
}

function curveData(c: CurveState) {
  return {
    creator: c.creator.toBase58(), platformTreasury: c.platformTreasury.toBase58(),
    virtualSol: s(c.virtualSol), virtualToken: s(c.virtualToken), vs: s(c.vs), vt: s(c.vt), realSol: s(c.realSol), realToken: s(c.realToken),
    curveSupply: s(c.curveSupply), migrationTokens: s(c.migrationTokens), graduationSol: s(c.graduationSol), migrationReserve: s(c.migrationReserve),
    platformFeeBps: c.platformFeeBps, creatorFeeBps: c.creatorFeeBps,
    protection: {
      maxBuySol: s(c.maxBuySol), maxSellTokens: s(c.maxSellTokens), maxWalletTokens: s(c.maxWalletTokens),
      protectionMaxBuySol: s(c.protectionMaxBuySol), noSell: c.protectionNoSell, oneBuyPerSlot: c.protectionOneBuyPerSlot,
    },
    startAt: date(c.startTs), protectionEndAt: date(c.protectionEndTs), lpMode: c.lpMode, lpLockSeconds: c.lpLockSeconds,
    buys: Number(c.buys), sells: Number(c.sells), volumeSol: s(c.volumeSol), createdAtChain: date(c.createdTs),
    graduatedAt: c.graduatedTs ? date(c.graduatedTs) : null, migratedAt: c.migratedTs ? date(c.migratedTs) : null,
    pool: c.status === "migrated" ? c.pool.toBase58() : null, lpMint: c.status === "migrated" ? c.lpMint.toBase58() : null,
    lpAmount: c.status === "migrated" ? s(c.lpAmount) : null, lpUnlockAt: c.lpUnlockTs ? date(c.lpUnlockTs) : null, lpWithdrawn: c.lpWithdrawn,
    poolSol: c.status === "migrated" ? s(c.poolSol) : null, poolTokens: c.status === "migrated" ? s(c.poolTokens) : null, burnedTokens: c.status === "migrated" ? s(c.burnedTokens) : null,
    indexedAt: new Date(),
  };
}

/** Upserts the row for a decoded curve account. A project is linked only if its owner's token mint matches. */
export const upsertCurve = (network: NetworkId, c: CurveState) => onceMore(() => writeCurve(network, c)); // two visitors may be the first together

async function writeCurve(network: NetworkId, c: CurveState) {
  const address = c.address.toBase58();
  const mint = c.mint.toBase58();
  const prev = await db.bondingCurve.findUnique({ where: { address_network: { address, network } }, select: { id: true, phase: true } });
  const phase = phaseFor(c.status, (prev?.phase as CurvePhase | undefined) ?? null);
  if (prev) {
    const row = await db.bondingCurve.update({ where: { id: prev.id }, data: { ...curveData(c), phase } });
    if (phase === "MIGRATED" && prev.phase !== "MIGRATED") await emitCurveMigrated(network, row);
    return row;
  }
  const project = await db.project.findFirst({ where: { tokenMint: mint, network }, select: { id: true } });
  return db.bondingCurve.create({ data: { address, network, mint, projectId: project?.id ?? null, phase, ...(await tokenLabel(network, mint)), ...curveData(c) } });
}

/** Webhook for the creator's account (if their wallet is verified with OZRAN). The event id makes it once per curve. */
async function emitCurveMigrated(network: NetworkId, row: { address: string; mint: string; creator: string; pool: string | null; tokenSymbol: string | null }) {
  const owner = await db.wallet.findUnique({ where: { address: row.creator }, select: { userId: true } });
  if (!owner) return;
  await emitEvent(owner.userId, "curve.migrated", `curve.migrated:${network}:${row.address}`, { network, curve: row.address, mint: row.mint, symbol: row.tokenSymbol, pool: row.pool });
}

export async function upsertLock(network: NetworkId, l: TokenLockState) {
  const data = {
    mint: l.mint.toBase58(), funder: l.funder.toBase58(), beneficiary: l.beneficiary.toBase58(), category: l.category,
    total: s(l.total), claimed: s(l.claimed), startAt: date(l.startTs), cliffAt: date(l.cliffTs), endAt: date(l.endTs),
    tranches: l.tranches.length ? l.tranches.map((t) => ({ ts: t.ts, amount: s(t.amount) })) : undefined, indexedAt: new Date(),
  };
  const address = l.address.toBase58();
  return onceMore(() => db.tokenLockRecord.upsert({ where: { address_network: { address, network } }, create: { address, network, ...data }, update: data }));
}

export async function refreshCurve(network: NetworkId, address: string) {
  const c = await readCurve(network, address);
  return c ? upsertCurve(network, c) : null;
}

type RawTx = NonNullable<Parameters<typeof solChange>[0]> & { slot: number; meta: { logMessages: string[] | null } | null };

/**
 * Reads one transaction and records what our program did in it. Returns the events found (empty for a failed or
 * unrelated transaction). Idempotent: trades are unique on (signature, event index).
 */
export async function ingestSignature(network: NetworkId, signature: string, opts: { trigger?: string } = {}): Promise<CurveEvent[]> {
  const tx = await rpc<RawTx | null>(network, "getTransaction", [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
  if (!tx?.meta || tx.meta.err) return [];
  const events = parseEventsFromLogs(tx.meta.logMessages ?? []);
  const curves = new Set<string>();
  const locks = new Set<string>();
  /** Trades whose platform fee is for an OZRAN wallet. */
  const charged: { mint: string; treasury: string; trader: string; at: Date }[] = [];
  let idx = 0;
  for (const e of events) {
    const i = idx++;
    if (e.kind === "Traded") {
      let row = await db.bondingCurve.findUnique({ where: { address_network: { address: e.curve, network } }, select: { id: true, mint: true, platformTreasury: true } });
      if (!row) row = await refreshCurve(network, e.curve);
      if (!row) continue;
      await onceMore(() => db.curveTrade.upsert({
        where: { signature_eventIndex: { signature, eventIndex: i } },
        update: {},
        create: {
          curveId: row.id, signature, eventIndex: i, slot: BigInt(tx.slot), trader: e.trader, isBuy: e.isBuy,
          solAmount: s(e.solAmount), tokenAmount: s(e.tokenAmount), platformFee: s(e.platformFee), creatorFee: s(e.creatorFee),
          vs: s(e.vs), vt: s(e.vt), realSol: s(e.realSol), realToken: s(e.realToken), ts: date(e.ts),
        },
      }));
      curves.add(e.curve);
      if (e.platformFee > 0n && isFeeTreasury(row.platformTreasury)) charged.push({ mint: row.mint, treasury: row.platformTreasury, trader: e.trader, at: date(e.ts) });
    } else if (e.kind === "CurveMigrated") {
      const row = await refreshCurve(network, e.curve);
      if (row && !(await db.curveMigration.findFirst({ where: { curveId: row.id, signature } }))) {
        const attempt = (await db.curveMigration.count({ where: { curveId: row.id } })) + 1;
        await db.curveMigration.create({ data: { curveId: row.id, attempt, status: "succeeded", trigger: opts.trigger ?? "chain", signature, finishedAt: date(e.ts) } });
      }
    } else if (e.kind === "LockCreated" || e.kind === "LockClaimed") {
      locks.add(e.lock);
    } else if ("curve" in e) {
      curves.add(e.curve);
    }
  }
  // The launch program pays OZRAN's fee itself, or leaves it in the launch when the wallet cannot take it. So the receipt is
  // for what reached the wallet, not for what the event says: one per transaction.
  const [first] = charged;
  const lamports = first ? solChange(tx, first.treasury) ?? 0 : 0;
  if (lamports > 0) await recordFee({ feeKey: "curve_trade_bps", network, signature, payer: first.trader, treasury: first.treasury, lamports: BigInt(lamports), paidAt: first.at, description: `Launch curve trade fee (${first.mint})`, mint: first.mint });
  for (const c of curves) await refreshCurve(network, c);
  for (const l of locks) {
    const st = await readLock(network, l);
    if (st) await upsertLock(network, st);
  }
  return events;
}

const SIG_PAGE = 1000;
const MAX_SIG_PAGES = 10;

/**
 * Catches up one curve: every new signature since the last one processed, oldest first, at most `limit` per call.
 * The RPC returns newest first, so the pending range is paged back to the last processed signature (or to the start
 * of the history) before anything is ingested; a backlog larger than `limit` then catches up over the next runs
 * instead of skipping the older trades.
 */
export async function syncCurve(network: NetworkId, row: { id: string; address: string; lastSignature: string | null }, limit = 50) {
  type Sig = { signature: string; err: unknown };
  const pending: Sig[] = []; // newest first
  let before: string | undefined;
  for (let page = 0; ; page++) {
    const sigs = await rpc<Sig[]>(network, "getSignaturesForAddress", [row.address, {
      limit: SIG_PAGE, commitment: "confirmed", ...(before ? { before } : {}), ...(row.lastSignature ? { until: row.lastSignature } : {}),
    }]);
    pending.push(...sigs);
    if (sigs.length < SIG_PAGE) break;
    if (page + 1 >= MAX_SIG_PAGES) {
      console.warn(`[curves] ${row.address}: more than ${SIG_PAGE * MAX_SIG_PAGES} pending signatures; older ones are not indexed`);
      break;
    }
    before = sigs[sigs.length - 1].signature;
  }
  const batch = pending.reverse().slice(0, limit); // oldest first
  for (const sig of batch) {
    if (!sig.err) await ingestSignature(network, sig.signature);
  }
  if (batch.length) await db.bondingCurve.update({ where: { id: row.id }, data: { lastSignature: batch[batch.length - 1].signature } });
  await refreshCurve(network, row.address);
  return batch.length;
}

type ProgramAcc = { pubkey: string; account: RawAcc };
const discFilter = (disc: readonly number[], size: number) => [{ dataSize: size }, { memcmp: { offset: 0, bytes: bs58.encode(Uint8Array.from(disc)) } }];

/** Finds every curve of the program (also ones created outside OZRAN's pages). Cached 5 minutes. */
export function discoverCurves(network: NetworkId) {
  return cached(`curves:discover:${network}`, 5 * 60_000, async () => {
    const accs = await rpc<ProgramAcc[]>(network, "getProgramAccounts", [LAUNCHPAD_PROGRAM_ID, { encoding: "base64", commitment: "confirmed", filters: discFilter(CURVE_ACCOUNT.Curve, CURVE_SIZE) }]);
    let n = 0;
    for (const a of accs) {
      const c = decodeCurve(new PublicKey(a.pubkey), Buffer.from(a.account.data[0], "base64"));
      if (c) { await upsertCurve(network, c); n++; }
    }
    return n;
  });
}

export function discoverLocks(network: NetworkId) {
  return cached(`locks:discover:${network}`, 5 * 60_000, async () => {
    const accs = await rpc<ProgramAcc[]>(network, "getProgramAccounts", [LAUNCHPAD_PROGRAM_ID, { encoding: "base64", commitment: "confirmed", filters: discFilter(CURVE_ACCOUNT.TokenLock, TOKEN_LOCK_SIZE) }]);
    let n = 0;
    for (const a of accs) {
      const l = decodeTokenLock(new PublicKey(a.pubkey), Buffer.from(a.account.data[0], "base64"));
      if (l) { await upsertLock(network, l); n++; }
    }
    return n;
  });
}

/** Locks for a mint, refreshed from the chain when the cached rows are older than a minute. */
export async function locksForMint(network: NetworkId, mint: string) {
  const rows = await db.tokenLockRecord.findMany({ where: { mint, network }, orderBy: { endAt: "asc" } });
  const stale = rows.filter((r) => Date.now() - r.indexedAt.getTime() > 60_000);
  for (const r of stale.slice(0, 10)) {
    const st = await readLock(network, r.address).catch(() => null);
    if (st) await upsertLock(network, st);
  }
  return stale.length ? db.tokenLockRecord.findMany({ where: { mint, network }, orderBy: { endAt: "asc" } }) : rows;
}
