/**
 * OZRAN Market Pulse: a 0–100 breadth index from a market summary (top tokens by the category's ranking).
 * 60% breadth (share of gainers among tokens with a known 24h change) + 40% median 24h change, clamped to ±10%.
 * Descriptive only: it says how broad the move is, not where prices go next.
 */
export type PulseInput = { gainers: number; losers: number; medianChange24h: number | null };
export type PulseZone = "veryWeak" | "weak" | "neutral" | "strong" | "veryStrong";

export function pulseIndex(s: PulseInput): { index: number; zone: PulseZone; breadth: number } | null {
  const known = s.gainers + s.losers;
  if (!known || s.medianChange24h === null || !Number.isFinite(s.medianChange24h)) return null;
  const breadth = s.gainers / known;
  const med = (Math.min(10, Math.max(-10, s.medianChange24h)) + 10) / 20;
  const index = Math.round(100 * (0.6 * breadth + 0.4 * med));
  const zone: PulseZone = index < 25 ? "veryWeak" : index < 45 ? "weak" : index <= 55 ? "neutral" : index <= 75 ? "strong" : "veryStrong";
  return { index, zone, breadth };
}
