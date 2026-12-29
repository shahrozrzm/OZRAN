import { describe, expect, it } from "vitest";
import { portfolioRisk, type RiskPosition } from "@/lib/intel/portfolio-risk";

const p = (mint: string, valueUsd: number | null, score: number | null, riskClass: RiskPosition["riskClass"], reference = false): RiskPosition => ({ mint, symbol: null, valueUsd, score, riskClass, complete: true, reference });

describe("portfolioRisk", () => {
  it("weights scores by value and treats SOL/stables as reference", () => {
    const r = portfolioRisk([p("SOL", 500, null, null, true), p("A", 300, 80, "lower"), p("B", 200, 20, "high")]);
    expect(r.totalUsd).toBe(1000);
    expect(r.weightedScore).toBeCloseTo((500 * 100 + 300 * 80 + 200 * 20) / 1000);
    expect(r.byClass).toMatchObject({ lower: 80, high: 20 });
    expect(r.flags).not.toContain("highRiskShare");
  });
  it("flags concentration, high-risk share, unscored and unpriced", () => {
    const r = portfolioRisk([p("A", 700, 30, "elevated"), p("B", 200, null, null), p("C", 100, 10, "high"), p("D", null, null, null)]);
    expect(r.concentrationPct).toBe(70);
    expect(r.concentrationMint).toBe("A");
    expect(r.flags).toEqual(expect.arrayContaining(["concentration", "highRiskShare", "unpriced"]));
    expect(r.unpriced).toBe(1);
    expect(portfolioRisk([p("A", 100, null, null)]).flags).toContain("unscored");
  });
  it("handles an empty or unpriced portfolio", () => {
    expect(portfolioRisk([])).toMatchObject({ totalUsd: 0, weightedScore: null, flags: [] });
    expect(portfolioRisk([p("A", null, null, null)]).weightedScore).toBeNull();
  });
});
