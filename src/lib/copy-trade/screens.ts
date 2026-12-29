/**
 * Pre-buy screens for automated copy trading (docs/COPY_BOT_UPGRADE_PLAN.md, stage A). Pure functions: the executors
 * call them with chain data they already read. Sells are never screened: copying an exit is always allowed.
 * Defaults approved by the owner on 2026-12-10. They are floors; a stricter user setting may be added later, never a laxer one.
 */
import type { NetworkId } from "@/lib/env";
import { quoteExactIn, type PoolState } from "@/lib/solana/cpmm";

export const SCREEN_DEFAULTS: Record<NetworkId, { minLiquidityLamports: bigint; minPoolAgeSec: number; maxRoundTripLossBps: number }> = {
  // Mainnet floor approved by the owner: 5 SOL on the SOL side of the pool.
  mainnet: { minLiquidityLamports: 5_000_000_000n, minPoolAgeSec: 600, maxRoundTripLossBps: 1_000 },
  // Devnet pools are small test pools; the floor is lower so the bot can be tried with Devnet SOL.
  devnet: { minLiquidityLamports: 500_000_000n, minPoolAgeSec: 600, maxRoundTripLossBps: 1_000 },
};

export type ScreenSkip = "lowLiquidity" | "newPool" | "roundTrip";

/**
 * Round trip: buy `amountIn`, then sell what that buy returns back into the pool as it is after the buy.
 * Returns the loss in basis points of `amountIn`, or null without a quote. On a constant-product pool the price impact
 * of the two legs cancels out, so this measures what a pool charges to get in and out (trade fee plus creator fee on
 * both legs): it catches pools whose fees make an exit expensive. Price impact is screened separately (maxImpactBps).
 */
export function roundTripLossBps(state: PoolState, amountIn: bigint): number | null {
  const buy = quoteExactIn(state, "buy", amountIn, 0);
  if (!buy) return null;
  const solIn = amountIn - buy.fee;
  const after: PoolState = { ...state, reserveSol: state.reserveSol + solIn, reserveToken: state.reserveToken - buy.out };
  if (after.reserveToken <= 0n) return null;
  const sell = quoteExactIn(after, "sell", buy.out, 0);
  if (!sell) return null;
  const lost = amountIn - sell.out;
  return lost <= 0n ? 0 : Number((lost * 10_000n) / amountIn);
}

/** The first screen a CPMM pool fails for a buy of `amountIn`, or null when it passes all of them. */
export function screenPool(state: PoolState, amountIn: bigint, network: NetworkId, nowSec: number): ScreenSkip | null {
  const d = SCREEN_DEFAULTS[network];
  if (state.reserveSol < d.minLiquidityLamports) return "lowLiquidity";
  // open_time is when the pool allowed trading; a pool opened less than 10 minutes ago is a common rug pattern.
  if (state.pool.openTime > 0n && BigInt(nowSec) - state.pool.openTime < BigInt(d.minPoolAgeSec)) return "newPool";
  const loss = roundTripLossBps(state, amountIn);
  if (loss == null || loss > d.maxRoundTripLossBps) return "roundTrip";
  return null;
}

/** Block-list lookup: a buy is refused when either the leader or the token is listed (all networks or this one). */
export function blockedReason(blocks: { kind: string; value: string; network: string | null }[], network: NetworkId, leader: string, mint: string): "blockedLeader" | "blockedMint" | null {
  const hit = (kind: string, value: string) => blocks.some((b) => b.kind === kind && b.value === value && (b.network == null || b.network === network));
  if (hit("leader", leader)) return "blockedLeader";
  if (hit("mint", mint)) return "blockedMint";
  return null;
}
