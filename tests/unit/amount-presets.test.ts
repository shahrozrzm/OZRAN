import { describe, expect, it } from "vitest";
import { PRESET_BPS, SOL_FEE_RESERVE, parsePercent, presetAmount, spendable } from "@/lib/trade/amount-presets";

const SOL = 1_000_000_000n;

describe("amount presets", () => {
  it("SOL keeps the fee reserve; tokens can be spent in full", () => {
    expect(spendable(2n * SOL, true)).toBe(2n * SOL - SOL_FEE_RESERVE);
    expect(spendable(SOL_FEE_RESERVE, true)).toBe(0n);
    expect(spendable(5n, true)).toBe(0n);
    expect(spendable(0n, false)).toBe(0n);
    expect(spendable(123n, false)).toBe(123n);
  });

  it("10/25/50/75/100% of what can be spent, rounded down, never above the balance", () => {
    const bal = 1_010_000_000n; // 1.01 SOL -> 1 SOL spendable
    expect(PRESET_BPS.map((b) => presetAmount(bal, b, { isSol: true }))).toEqual([100_000_000n, 250_000_000n, 500_000_000n, 750_000_000n, 1_000_000_000n]);
    expect(presetAmount(999n, 10_000, { isSol: false })).toBe(999n);
    expect(presetAmount(999n, 5_000, { isSol: false })).toBe(499n);
    for (const b of PRESET_BPS) for (const x of [0n, 1n, 7n, 10n ** 18n, 2n ** 64n - 1n]) expect(presetAmount(x, b, { isSol: false })).toBeLessThanOrEqual(x);
  });

  it("leaves room for a fee paid on top so amount + fee still fits", () => {
    const bal = 1_010_000_000n;
    const a = presetAmount(bal, 10_000, { isSol: true, extraBps: 30 });
    expect(a + (a * 30n) / 10_000n).toBeLessThanOrEqual(bal - SOL_FEE_RESERVE);
    expect(a).toBeGreaterThan(996_000_000n);
  });

  it("refuses invalid percentages", () => {
    expect(presetAmount(100n, 0, { isSol: false })).toBe(0n);
    expect(presetAmount(100n, 10_001, { isSol: false })).toBe(0n);
    expect(presetAmount(100n, 12.5, { isSol: false })).toBe(0n);
    expect(parsePercent("12.5")).toBe(1_250);
    expect(parsePercent("100")).toBe(10_000);
    expect(parsePercent("0.01")).toBe(1);
    for (const bad of ["0", "101", "-5", "abc", "1e2", "", "12.345", "50%"]) expect(parsePercent(bad), bad).toBeNull();
  });
});
