import type { RiskClass } from "@/lib/trust/score";

export interface RiskPosition { mint: string; symbol: string | null; valueUsd: number | null; score: number | null; riskClass: RiskClass | null; complete: boolean; reference: boolean }
export type RiskFlag = "highRiskShare" | "concentration" | "unscored" | "unpriced";

/**
 * Pure: portfolio-level risk from per-token Trust Scores, weighted by USD value. SOL and the major stablecoins are
 * "reference" assets (not scored, counted as lower risk). Unpriced positions are never given a value; they are
 * reported as a count only.
 */
export function portfolioRisk(ps: RiskPosition[]) {
  const priced = ps.filter((p) => p.valueUsd != null && p.valueUsd > 0);
  const total = priced.reduce((a, p) => a + p.valueUsd!, 0);
  const share = (f: (p: RiskPosition) => boolean) => (total > 0 ? (priced.filter(f).reduce((a, p) => a + p.valueUsd!, 0) / total) * 100 : 0);
  const scored = priced.filter((p) => p.reference || p.score != null);
  const scoredValue = scored.reduce((a, p) => a + p.valueUsd!, 0);
  const weightedScore = scoredValue > 0 ? scored.reduce((a, p) => a + (p.reference ? 100 : p.score!) * p.valueUsd!, 0) / scoredValue : null;
  const byClass = {
    lower: share((p) => p.reference || p.riskClass === "lower"),
    moderate: share((p) => !p.reference && p.riskClass === "moderate"),
    elevated: share((p) => !p.reference && p.riskClass === "elevated"),
    high: share((p) => !p.reference && p.riskClass === "high"),
    unscored: share((p) => !p.reference && p.score == null),
  };
  const largest = [...priced].sort((a, b) => b.valueUsd! - a.valueUsd!)[0] ?? null;
  const largestNonRef = [...priced].filter((p) => !p.reference).sort((a, b) => b.valueUsd! - a.valueUsd!)[0] ?? null;
  const concentrationPct = largestNonRef && total > 0 ? (largestNonRef.valueUsd! / total) * 100 : 0;
  const flags: RiskFlag[] = [];
  if (byClass.high + byClass.elevated >= 25) flags.push("highRiskShare");
  if (concentrationPct >= 50) flags.push("concentration");
  if (byClass.unscored >= 25) flags.push("unscored");
  const unpriced = ps.filter((p) => p.valueUsd == null).length;
  if (unpriced > 0) flags.push("unpriced");
  return { totalUsd: total, weightedScore, byClass, largest: largest?.mint ?? null, concentrationPct, concentrationMint: largestNonRef?.mint ?? null, unpriced, flags };
}
