/** Pure parsing for copy-trading signals (no I/O), unit-tested. */
import { NATIVE_MINT } from "@/lib/solana/constants";

export type TokenBal = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string; decimals: number } };
export type RawSwapTx = {
  blockTime: number | null;
  meta: { err: unknown; fee: number; preBalances: number[]; postBalances: number[]; preTokenBalances?: TokenBal[]; postTokenBalances?: TokenBal[] } | null;
  transaction: { message: { accountKeys: { pubkey: string }[] } };
};

export type CopySignal = {
  signature: string;
  blockTime: number | null;
  side: "buy" | "sell";
  mint: string;
  decimals: number;
  /** Lamports the leader spent (buy) or received (sell), fees excluded. */
  solLamports: string;
  tokenAmount: string;
  /** For sells: the share of the leader's position sold, in basis points (10000 = everything). */
  soldShareBps: number | null;
};

/** Ignore dust: SOL moves under this size are fees, rent or tips, not trades. */
const MIN_TRADE_LAMPORTS = 1_000_000n; // 0.001 SOL

/** Pure: turns one parsed transaction into a signal when it is a SOL ⇄ single-token swap by `leader`. */
export function swapSignalFromTx(signature: string, tx: RawSwapTx, leader: string): CopySignal | null {
  const meta = tx.meta;
  if (!meta || meta.err) return null;
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey);
  const idx = keys.indexOf(leader);
  if (idx < 0) return null;
  // Native SOL change, adding back the fee when the leader paid it.
  let sol = BigInt(meta.postBalances[idx] - meta.preBalances[idx] + (idx === 0 ? meta.fee : 0));

  const pre = new Map<string, { amount: bigint; decimals: number }>();
  const delta = new Map<string, { amount: bigint; decimals: number }>();
  const add = (map: Map<string, { amount: bigint; decimals: number }>, b: TokenBal, sign: 1n | -1n) => {
    if (b.owner !== leader) return;
    const cur = map.get(b.mint) ?? { amount: 0n, decimals: b.uiTokenAmount.decimals };
    map.set(b.mint, { amount: cur.amount + sign * BigInt(b.uiTokenAmount.amount), decimals: b.uiTokenAmount.decimals });
  };
  for (const b of meta.preTokenBalances ?? []) { add(pre, b, 1n); add(delta, b, -1n); }
  for (const b of meta.postTokenBalances ?? []) add(delta, b, 1n);

  // Wrapped SOL counts as SOL.
  const wsol = delta.get(NATIVE_MINT);
  if (wsol) { sol += wsol.amount; delta.delete(NATIVE_MINT); }
  const moved = [...delta.entries()].filter(([, v]) => v.amount !== 0n);
  if (moved.length !== 1) return null;
  const [mint, { amount, decimals }] = moved[0];

  if (sol <= -MIN_TRADE_LAMPORTS && amount > 0n) {
    return { signature, blockTime: tx.blockTime, side: "buy", mint, decimals, solLamports: (-sol).toString(), tokenAmount: amount.toString(), soldShareBps: null };
  }
  if (sol >= MIN_TRADE_LAMPORTS && amount < 0n) {
    const before = pre.get(mint)?.amount ?? 0n;
    const sold = -amount;
    const share = before > 0n ? Number((sold * 10_000n) / before) : 10_000;
    return { signature, blockTime: tx.blockTime, side: "sell", mint, decimals, solLamports: sol.toString(), tokenAmount: sold.toString(), soldShareBps: Math.min(10_000, Math.max(1, share)) };
  }
  return null;
}

/** Suggested SOL size for copying a buy, from the follower's own settings. */
export function suggestedBuyLamports(f: { sizing: string; fixedLamports: bigint; ratioBps: number; maxLamports: bigint }, leaderLamports: bigint) {
  const raw = f.sizing === "ratio" ? (leaderLamports * BigInt(f.ratioBps)) / 10_000n : f.fixedLamports;
  return raw > f.maxLamports ? f.maxLamports : raw;
}
