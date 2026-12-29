import type { RiskClass } from "@/lib/trust/score";
import { NATIVE_MINT, USDC_MINT_DEVNET, USDC_MINT_MAINNET, USDT_MINT_MAINNET } from "@/lib/solana/constants";

const REFERENCE = new Set<string>([NATIVE_MINT, USDC_MINT_MAINNET, USDC_MINT_DEVNET, USDT_MINT_MAINNET]);
/** Tokens that are scored, largest first, and how many of them one request takes. */
export const SCORED_LIMIT = 12;
export const SCORE_BATCH = 3;
export type TokenScore = { mint: string; score: number | null; riskClass: RiskClass | null; complete: boolean };
type Holding = { mint: string; symbol: string | null; valueUsd: number | null };

const bySize = <T extends Holding>(ps: T[]) => [...ps].sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));

/** Pure: the tokens worth a score, in portions that one request can carry. */
export function scoreBatches(ps: Holding[]): string[][] {
  const mints = [...new Set(bySize(ps).filter((p) => !REFERENCE.has(p.mint) && p.valueUsd != null).map((p) => p.mint))].slice(0, SCORED_LIMIT);
  return Array.from({ length: Math.ceil(mints.length / SCORE_BATCH) }, (_, i) => mints.slice(i * SCORE_BATCH, (i + 1) * SCORE_BATCH));
}

/** Pure: the holdings with the scores that were read. */
export function withScores(ps: Holding[], scores: TokenScore[]): RiskPosition[] {
  const by = new Map(scores.map((s) => [s.mint, s]));
  return bySize(ps).map(({ mint, symbol, valueUsd }) => {
    const s = by.get(mint);
    return { mint, symbol, valueUsd, reference: REFERENCE.has(mint), score: s?.score ?? null, riskClass: s?.riskClass ?? null, complete: s?.complete ?? false };
  });
}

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
