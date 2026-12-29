import { vested } from "@/lib/launchpad/program";

/** The on-chain vesting fields of a launchpad sale (read from the chain, never from the database). */
export interface SaleVesting { totalEntitled: bigint; totalClaimed: bigint; tgeBps: number; cliffSeconds: number; vestingSeconds: number; finalized: boolean; finalizedTs: number; cancelled: boolean; endTs: number }

export interface UnlockView {
  state: "pending" | "vesting" | "fullyUnlocked" | "cancelled";
  unlockedNow: bigint; lockedNow: bigint; unlockedPct: number;
  next30d: bigint;
  tgeAt: number | null; cliffEndsAt: number | null; fullyUnlockedAt: number | null;
  points: { t: number; unlocked: bigint }[];
}

/**
 * Pure: the sale's token unlock timeline, using the same formula as the program (`vested`). Before finalization the
 * dates are not known yet (they start at finalization), so only the terms are shown.
 */
export function unlockView(s: SaleVesting, now: number): UnlockView {
  const total = s.totalEntitled;
  if (s.cancelled) return { state: "cancelled", unlockedNow: 0n, lockedNow: 0n, unlockedPct: 0, next30d: 0n, tgeAt: null, cliffEndsAt: null, fullyUnlockedAt: null, points: [] };
  if (!s.finalized) return { state: "pending", unlockedNow: 0n, lockedNow: total, unlockedPct: 0, next30d: 0n, tgeAt: null, cliffEndsAt: null, fullyUnlockedAt: null, points: [] };
  const f = s.finalizedTs;
  const at = (t: number) => vested(total, s.tgeBps, f, s.cliffSeconds, s.vestingSeconds, t);
  const end = f + s.cliffSeconds + s.vestingSeconds;
  const u = at(now);
  const steps = 24;
  const points = [{ t: f, unlocked: at(f) }];
  if (s.cliffSeconds > 0) points.push({ t: f + s.cliffSeconds, unlocked: at(f + s.cliffSeconds) });
  for (let i = 1; i <= steps && s.vestingSeconds > 0; i++) { const t = f + s.cliffSeconds + Math.round((s.vestingSeconds * i) / steps); points.push({ t, unlocked: at(t) }); }
  return {
    state: u >= total ? "fullyUnlocked" : "vesting",
    unlockedNow: u, lockedNow: total - u, unlockedPct: total > 0n ? Number((u * 10_000n) / total) / 100 : 0,
    next30d: at(now + 30 * 86_400) - u,
    tgeAt: f, cliffEndsAt: s.cliffSeconds > 0 ? f + s.cliffSeconds : null, fullyUnlockedAt: end,
    points,
  };
}
