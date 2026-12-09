/**
 * Pure rules for vault automation (Phase 5b). The program enforces the limits on-chain; these are the server's own
 * checks before it signs, and the reasons shown to the user.
 */
import { PublicKey } from "@solana/web3.js";
import type { CopySignal } from "@/lib/copy-trade/parse";
import { MAX_SIGNAL_AGE_SEC } from "@/lib/swig/plan";
import { MAX_DAILY_BUY_LAMPORTS, MAX_EXPIRY_SECONDS, type VaultState } from "./program";

/** The program refuses signals more than 120 s old; the server stays inside that. */
export const VAULT_MAX_SIGNAL_AGE_SEC = Math.min(MAX_SIGNAL_AGE_SEC, 110);

export type VaultCheck =
  | { ok: true; dailyCapLamports: bigint; maxBuyLamports: bigint; expiresAtSec: number; allowSells: boolean }
  | { ok: false; reason: "notOwner" | "wrongConfig" | "noExecutor" | "paused" | "expired" | "noPolicy" | "capTooHigh" | "expiryTooFar" };

/** Whether a vault, as read from chain, is set up for OZRAN's executor. */
export function checkVault(v: VaultState, p: { owner: PublicKey; config: PublicKey; executor: PublicKey; nowSec: number }): VaultCheck {
  if (!v.owner.equals(p.owner)) return { ok: false, reason: "notOwner" };
  if (!v.config.equals(p.config)) return { ok: false, reason: "wrongConfig" };
  if (!v.executor.equals(p.executor)) return { ok: false, reason: "noExecutor" };
  if (v.paused) return { ok: false, reason: "paused" };
  if (v.policy.maxBuy === 0n) return { ok: false, reason: "noPolicy" };
  const exp = Number(v.policy.expiresAt);
  if (exp <= p.nowSec) return { ok: false, reason: "expired" };
  if (exp > p.nowSec + MAX_EXPIRY_SECONDS) return { ok: false, reason: "expiryTooFar" };
  if (v.policy.dailyBuyCap > MAX_DAILY_BUY_LAMPORTS) return { ok: false, reason: "capTooHigh" };
  return { ok: true, dailyCapLamports: v.policy.dailyBuyCap, maxBuyLamports: v.policy.maxBuy, expiresAtSec: exp, allowSells: v.policy.allowSells };
}

export type SellSkip = "side" | "stale" | "beforeStart" | "sellsOff" | "noShare" | "notFollowed" | "nothingToSell";
export type SellPlan = { shareBps: number } | { skip: SellSkip };

/** Whether and how much to sell when a leader sells: the leader's sold share of their holding. */
export function planSell(p: {
  signal: Pick<CopySignal, "side" | "blockTime" | "soldShareBps">;
  copySells: boolean;
  allowSells: boolean;
  enabledAtSec: number;
  nowSec: number;
  positionAmount: bigint | null;
}): SellPlan {
  const s = p.signal;
  if (s.side !== "sell") return { skip: "side" };
  if (s.blockTime == null || s.blockTime < p.enabledAtSec) return { skip: "beforeStart" };
  if (p.nowSec - s.blockTime > VAULT_MAX_SIGNAL_AGE_SEC) return { skip: "stale" };
  if (!p.copySells) return { skip: "notFollowed" };
  if (!p.allowSells) return { skip: "sellsOff" };
  if (!p.positionAmount || p.positionAmount <= 0n) return { skip: "nothingToSell" };
  const share = s.soldShareBps ?? 0;
  if (!Number.isInteger(share) || share < 1 || share > 10_000) return { skip: "noShare" };
  return { shareBps: share };
}

/** Same as the program's `sell_amount`: tokens a sell of `shareBps` takes from the vault, or null if nothing. */
export function sellAmount(positionAmount: bigint, shareBps: number, vaultBalance: bigint): bigint | null {
  if (shareBps < 1 || shareBps > 10_000 || positionAmount <= 0n) return null;
  const target = shareBps === 10_000 ? positionAmount : (positionAmount * BigInt(shareBps)) / 10_000n;
  const amount = target < vaultBalance ? target : vaultBalance;
  return amount > 0n ? amount : null;
}
