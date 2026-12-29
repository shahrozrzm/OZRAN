/**
 * Take-profit / stop-loss alerts (stage A3, option b approved by the owner): the server only tells the owner; the
 * owner sells with one signature. Pure decision: compares what selling now would return with what the tokens cost.
 */
export const EXIT_CHECK_EVERY_MS = 5 * 60 * 1000;
export const MAX_EXIT_POSITIONS = 5;
export const TP_RANGE = { min: 100, max: 100_000 } as const; // +1 % … +1000 %
export const SL_RANGE = { min: 100, max: 9_500 } as const; //  −1 % … −95 %

export function exitAlert(costLamports: bigint, valueLamports: bigint, takeProfitBps: number | null, stopLossBps: number | null): "tp" | "sl" | null {
  if (costLamports <= 0n) return null;
  if (takeProfitBps != null && valueLamports * 10_000n >= costLamports * BigInt(10_000 + takeProfitBps)) return "tp";
  if (stopLossBps != null && valueLamports * 10_000n <= costLamports * BigInt(10_000 - stopLossBps)) return "sl";
  return null;
}

/** Signed change in percent with one decimal, e.g. "+52.3" or "-25.0". */
export function changePct(costLamports: bigint, valueLamports: bigint): string {
  if (costLamports <= 0n) return "0";
  const tenths = ((valueLamports - costLamports) * 1_000n) / costLamports;
  const n = Number(tenths) / 10;
  return `${n > 0 ? "+" : ""}${n.toFixed(1)}`;
}
