/**
 * Copy bot rules (pure, no I/O, unit-tested).
 *
 * The bot watches followed wallets and decides which of their swaps are worth preparing for the user.
 * It never signs: a signal that passes every rule becomes a prepared order the user approves in their
 * own wallet. Rules run on what the chain says, never on numbers typed into the page.
 */
import type { CopySignal } from "./parse";

export type BotSettings = {
  /** "paper": simulated fills at live quotes, no wallet needed. "live": real orders, each one signed by the user. */
  mode: "paper" | "live";
  /** Copy buys only, or buys and sells (sells also need the follow's own "copy sells" switch). */
  sides: "buy" | "both";
  /** Ignore signals older than this, in seconds: copying a stale trade is buying someone else's exit. */
  maxAgeSec: number;
  /** Most SOL the bot may prepare across all buys in one UTC day, in lamports. */
  dailyCapLamports: bigint;
  /** Skip tokens whose creator can still mint more supply. */
  skipMintAuthority: boolean;
  /** Skip tokens whose creator can freeze holders' accounts. */
  skipFreezeAuthority: boolean;
  /** Skip a copy when the quote's price impact is above this percentage (a sign of thin liquidity). */
  maxImpactPct: number;
  /** Ask the browser to show a notification for each prepared order. */
  notify: boolean;
};

export const DEFAULT_BOT: BotSettings = {
  mode: "paper",
  sides: "buy",
  maxAgeSec: 180,
  dailyCapLamports: 1_000_000_000n,
  skipMintAuthority: true,
  skipFreezeAuthority: true,
  maxImpactPct: 3,
  notify: true,
};

export type SkipReason = "side" | "stale" | "seen" | "beforeStart" | "cap" | "mintAuthority" | "freezeAuthority" | "impact" | "noQuote" | "nothingToSell" | "dismissed";

export type BotSignal = Pick<CopySignal, "signature" | "blockTime" | "side"> & { suggestedLamports: string | null };

/** First pass, before any network call: side, age, start time and duplicates. */
export function screenSignal(s: BotSignal, cfg: BotSettings, ctx: { nowSec: number; startedAtSec: number; seen: ReadonlySet<string> }): SkipReason | null {
  if (ctx.seen.has(s.signature)) return "seen";
  if (s.blockTime == null || s.blockTime < ctx.startedAtSec) return "beforeStart";
  if (s.side === "sell" && cfg.sides === "buy") return "side";
  if (ctx.nowSec - s.blockTime > cfg.maxAgeSec) return "stale";
  return null;
}

/** Second pass, on the token's on-chain authorities. */
export function screenMint(m: { mintAuthority: string | null; freezeAuthority: string | null }, cfg: BotSettings): SkipReason | null {
  if (cfg.skipMintAuthority && m.mintAuthority) return "mintAuthority";
  if (cfg.skipFreezeAuthority && m.freezeAuthority) return "freezeAuthority";
  return null;
}

/** Third pass, on the live quote. Unknown impact (no figure from the router) is not treated as safe. */
export function screenQuote(q: { priceImpactPct: number | null }, cfg: BotSettings): SkipReason | null {
  if (q.priceImpactPct == null || !Number.isFinite(q.priceImpactPct)) return "noQuote";
  if (q.priceImpactPct > cfg.maxImpactPct) return "impact";
  return null;
}

/** Buy size after the daily cap: what is left of the cap, or null when the cap is used up. */
export function capBuy(wantLamports: bigint, spentTodayLamports: bigint, cfg: BotSettings): bigint | null {
  const left = cfg.dailyCapLamports - spentTodayLamports;
  if (left < 1_000_000n) return null; // under 0.001 SOL left
  return wantLamports > left ? left : wantLamports;
}

/** UTC day key, used to reset the daily cap. */
export const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
