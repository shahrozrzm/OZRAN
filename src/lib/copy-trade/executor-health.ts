/**
 * Executor balance thresholds (stage A3). The executor pays network fees for the trades it sends from its own SOL.
 * Below MIN it stops before claiming any signal (src/lib/swig/executor.ts), so the bot is effectively off;
 * below LOW it still works but should be topped up soon (about 2,000 trades' worth of priority fees at the default).
 */
export const EXECUTOR_MIN_LAMPORTS = 5_000_000;
export const EXECUTOR_LOW_LAMPORTS = 50_000_000;

export function executorBalanceState(lamports: number): "operational" | "degraded" | "down" {
  if (lamports < EXECUTOR_MIN_LAMPORTS) return "down";
  if (lamports < EXECUTOR_LOW_LAMPORTS) return "degraded";
  return "operational";
}
