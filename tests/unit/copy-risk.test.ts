import { describe, expect, it } from "vitest";
import { RISK_DEFAULTS, costShare, dailyLossTripped, failureStreak } from "@/lib/copy-trade/risk";

const SOL = 1_000_000_000n;

describe("copy-trade risk limits", () => {
  it("keeps the owner-approved defaults", () => {
    expect(RISK_DEFAULTS).toEqual({ maxOpenPositions: 5, maxConsecutiveFailures: 3, maxDailyLossBps: 2_000 });
  });

  it("counts only the failures at the head of the list", () => {
    expect(failureStreak([])).toBe(0);
    expect(failureStreak(["FAILED", "FAILED", "CONFIRMED", "FAILED"])).toBe(2);
    expect(failureStreak(["FAILED", "FAILED", "FAILED"])).toBe(3);
    expect(failureStreak(["SENT", "FAILED", "FAILED"])).toBe(0);
  });

  it("trips at a 20 % realised loss of the SOL held before the window", () => {
    // Started with 10 SOL, lost 2: 2 / 10 = 20 % → trips.
    expect(dailyLossTripped(-2n * SOL, 8n * SOL)).toBe(true);
    // Lost 1.9 of 10: 19 % → does not trip.
    expect(dailyLossTripped(-1_900_000_000n, 8_100_000_000n)).toBe(false);
    // A profit or no trade never trips.
    expect(dailyLossTripped(0n, 0n)).toBe(false);
    expect(dailyLossTripped(5n * SOL, 0n)).toBe(false);
    // Everything lost: trips.
    expect(dailyLossTripped(-SOL, 0n)).toBe(true);
  });

  it("releases position cost pro rata, rounding down like the program", () => {
    expect(costShare(100n, 50n, 200n)).toBe(25n);
    expect(costShare(10n, 1n, 3n)).toBe(3n);
    expect(costShare(100n, 300n, 200n)).toBe(100n); // never more than the whole position
    expect(costShare(100n, 10n, 0n)).toBe(0n);
  });
});
