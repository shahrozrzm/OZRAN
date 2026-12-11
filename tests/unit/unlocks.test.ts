import { describe, expect, it } from "vitest";
import { unlockView, type SaleVesting } from "@/lib/intel/unlocks";

const DAY = 86_400;
const base: SaleVesting = { totalEntitled: 1_000_000n, totalClaimed: 0n, tgeBps: 2_000, cliffSeconds: 30 * DAY, vestingSeconds: 300 * DAY, finalized: true, finalizedTs: 1_000_000, cancelled: false, endTs: 999_000 };

describe("unlockView", () => {
  it("is pending before finalization and empty when cancelled", () => {
    expect(unlockView({ ...base, finalized: false }, 2_000_000)).toMatchObject({ state: "pending", lockedNow: 1_000_000n, tgeAt: null });
    expect(unlockView({ ...base, cancelled: true }, 2_000_000).state).toBe("cancelled");
  });
  it("unlocks the TGE share at finalization, holds during the cliff, then vests linearly", () => {
    const f = base.finalizedTs;
    expect(unlockView(base, f).unlockedNow).toBe(200_000n);
    expect(unlockView(base, f + 29 * DAY).unlockedNow).toBe(200_000n);
    expect(unlockView(base, f + 30 * DAY + 150 * DAY).unlockedNow).toBe(600_000n);
    const end = unlockView(base, f + 400 * DAY);
    expect(end).toMatchObject({ state: "fullyUnlocked", unlockedNow: 1_000_000n, lockedNow: 0n, unlockedPct: 100, fullyUnlockedAt: f + 330 * DAY });
  });
  it("reports the next 30 days and a monotone timeline that ends at the total", () => {
    const v = unlockView(base, base.finalizedTs + 30 * DAY);
    expect(v.next30d).toBe(80_000n); // 800k over 300 days
    for (let i = 1; i < v.points.length; i++) expect(v.points[i].unlocked >= v.points[i - 1].unlocked).toBe(true);
    expect(v.points.at(-1)!.unlocked).toBe(1_000_000n);
    expect(unlockView({ ...base, tgeBps: 10_000, cliffSeconds: 0, vestingSeconds: 0 }, base.finalizedTs).state).toBe("fullyUnlocked");
  });
});
