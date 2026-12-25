import "server-only";
import { db } from "./db";
import { feeTreasuries } from "./fees";
import { recordFee } from "./fee-receipts";
import { getPrices } from "@/lib/market";
import { CPMM } from "@/lib/solana/cpmm";
import { NATIVE_MINT } from "@/lib/solana/constants";
import { MIN_FEE_LAMPORTS } from "@/lib/trade/swap-fee";
import { JUPITER_PROGRAMS, feeTransferLamports, swapDeltas, type SwapTx } from "@/lib/trade/record";
import type { NetworkId } from "@/lib/env";

/**
 * A swap as a transaction on the chain shows it. Used by the trade record route (right after a swap, while the page is
 * open) and by the fee scan (later, when it was not). Nothing here comes from a browser but the signature.
 */
export type Swap = {
  network: NetworkId; signature: string; tx: SwapTx; payer: string; route: "jupiter" | "raydium-cpmm"; paidAt: Date;
  /** What the wallet spent and received, without the OZRAN fee; null when the balance changes do not show it. */
  amounts: ReturnType<typeof swapDeltas>;
  fee: { treasury: string; lamports: bigint } | null;
};

/** Null when the transaction is not a supported swap: Jupiter on Mainnet, a Raydium CPMM pool on both networks. */
export async function readSwap(network: NetworkId, signature: string, tx: SwapTx): Promise<Swap | null> {
  const payer = tx.transaction.message.accountKeys[0]?.pubkey;
  const programs = tx.transaction.message.instructions.map((i) => i.programId);
  const viaJupiter = network === "mainnet" && programs.some((p) => JUPITER_PROGRAMS.has(p));
  if (!payer || (!viaJupiter && !programs.includes(CPMM[network].programId.toBase58()))) return null;
  const amounts = tx.meta?.err ? null : swapDeltas(tx, payer);
  // The OZRAN fee, if any, as the chain shows it: a transfer from the payer to a fee wallet in this transaction.
  let fee: Swap["fee"] = null;
  if (!tx.meta?.err) {
    for (const treasury of await feeTreasuries(network)) {
      const lamports = feeTransferLamports(tx, payer, treasury);
      if (lamports >= MIN_FEE_LAMPORTS) { fee = { treasury, lamports }; break; }
    }
  }
  // It is kept out of the traded amounts.
  if (fee && amounts?.inputMint === NATIVE_MINT) amounts.inAmount -= fee.lamports;
  else if (fee && amounts?.outputMint === NATIVE_MINT) amounts.outAmount += fee.lamports;
  return { network, signature, tx, payer, route: viaJupiter ? "jupiter" : "raydium-cpmm", paidAt: tx.blockTime ? new Date(tx.blockTime * 1000) : new Date(), amounts, fee };
}

/** The receipt for the swap's OZRAN fee, whether or not the person is signed in. False when there is no fee or it has one. */
export async function saveSwapReceipt(s: Swap): Promise<boolean> {
  if (!s.fee) return false;
  const name = (mint: string) => (mint === NATIVE_MINT ? "SOL" : mint);
  const pair = s.amounts ? ` (${name(s.amounts.inputMint)} → ${name(s.amounts.outputMint)})` : "";
  return recordFee({ feeKey: "trading_bps", network: s.network, signature: s.signature, payer: s.payer, treasury: s.fee.treasury, lamports: s.fee.lamports, paidAt: s.paidAt, description: `Swap service fee${pair}` });
}

/** The swap in the account's trade history. Null when its amounts are not known. A second call returns the first record. */
export async function saveTrade(s: Swap, userId: string) {
  const { network, signature, amounts: a } = s;
  if (!a) return null;
  const prices = await getPrices([a.outputMint]).catch(() => ({} as Record<string, { usdPrice: number; decimals: number }>));
  const p = prices[a.outputMint];
  const usdValue = network === "mainnet" && p ? (Number(a.outAmount) / 10 ** p.decimals) * p.usdPrice : null;
  return db.$transaction(async (t) => {
    await t.transaction.upsert({ where: { signature_network: { signature, network } }, update: { status: "CONFIRMED" }, create: { userId, network, signature, kind: "swap", status: "CONFIRMED", wallet: s.payer, feeLamports: BigInt(s.tx.meta!.fee), meta: { inputMint: a.inputMint, outputMint: a.outputMint } } });
    return t.tradingHistory.create({ data: { userId, network, wallet: s.payer, signature, inputMint: a.inputMint, outputMint: a.outputMint, inAmount: a.inAmount.toString(), outAmount: a.outAmount.toString(), route: s.route, usdValue } });
  });
}
