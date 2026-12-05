/**
 * Leader track record (pure, unit-tested), computed from the wallet's own on-chain swaps in a recent window.
 * Only positions opened AND closed inside the window are scored: a sell with no buy we can see has an unknown cost,
 * so it is counted as a trade but never as a win or a loss. Figures are history, not a forecast.
 */
import type { CopySignal } from "./parse";

export type LeaderStats = {
  /** Swaps found in the window. */
  trades: number;
  buys: number;
  sells: number;
  tokens: number;
  /** Sells matched against buys seen in the window. */
  closed: number;
  wins: number;
  /** wins / closed, 0..1, or null with no closed positions. */
  winRate: number | null;
  /** SOL received minus average SOL cost on the matched part of sells (lamports, may be negative). */
  realizedLamports: string;
  /** SOL spent on buys in the window. */
  boughtLamports: string;
  /** Average seconds from first buy to a matched sell. */
  avgHoldSec: number | null;
  /** First and last trade time in the window (unix seconds). */
  from: number | null;
  to: number | null;
};

export function leaderStats(signals: CopySignal[]): LeaderStats {
  const ordered = [...signals].filter((s) => s.blockTime != null).sort((a, b) => a.blockTime! - b.blockTime!);
  const book = new Map<string, { tokens: bigint; cost: bigint; openedAt: number }>();
  let buys = 0, sells = 0, closed = 0, wins = 0, holdSum = 0, holdN = 0;
  let realized = 0n, bought = 0n;
  const mints = new Set<string>();
  for (const s of ordered) {
    mints.add(s.mint);
    const sol = BigInt(s.solLamports);
    const amt = BigInt(s.tokenAmount);
    if (s.side === "buy") {
      buys++;
      bought += sol;
      const p = book.get(s.mint);
      if (p && p.tokens > 0n) book.set(s.mint, { ...p, tokens: p.tokens + amt, cost: p.cost + sol });
      else book.set(s.mint, { tokens: amt, cost: sol, openedAt: s.blockTime! });
      continue;
    }
    sells++;
    const p = book.get(s.mint);
    if (!p || p.tokens <= 0n || amt <= 0n) continue;
    const matched = amt > p.tokens ? p.tokens : amt;
    const solFor = (sol * matched) / amt;
    const costFor = (p.cost * matched) / p.tokens;
    const pnl = solFor - costFor;
    realized += pnl;
    closed++;
    if (pnl > 0n) wins++;
    holdSum += s.blockTime! - p.openedAt;
    holdN++;
    book.set(s.mint, { ...p, tokens: p.tokens - matched, cost: p.cost - costFor });
  }
  return {
    trades: ordered.length,
    buys,
    sells,
    tokens: mints.size,
    closed,
    wins,
    winRate: closed ? wins / closed : null,
    realizedLamports: realized.toString(),
    boughtLamports: bought.toString(),
    avgHoldSec: holdN ? Math.round(holdSum / holdN) : null,
    from: ordered[0]?.blockTime ?? null,
    to: ordered.at(-1)?.blockTime ?? null,
  };
}
