/**
 * Risk limits for automated copy trading (docs/COPY_BOT_UPGRADE_PLAN.md, stage A1). Defaults approved by the owner on
 * 2026-12-10. Pure functions; the executors feed them database rows and the vault's on-chain counters.
 * Every limit only ever stops buying or stops the automation: none of them can move funds or block an exit.
 */
export const RISK_DEFAULTS = {
  /** New positions are not opened while the vault already holds this many (on-chain counter `open_positions`). */
  maxOpenPositions: 5,
  /** This many failed trades in a row (since the automation was last turned on) stop it. */
  maxConsecutiveFailures: 3,
  /** A realised loss of this share of the vault's SOL within 24 h stops it (basis points). */
  maxDailyLossBps: 2_000,
} as const;

/** Count of failed trades at the head of a newest-first list of settled or sent trades. Skips are not trades. */
export function failureStreak(statusesNewestFirst: readonly string[]): number {
  let n = 0;
  for (const s of statusesNewestFirst) { if (s !== "FAILED") break; n++; }
  return n;
}

/**
 * True when the realised P&L of the window is a loss of at least `maxDailyLossBps` of the SOL the vault had before it.
 * `solNow` is the vault's WSOL balance now; the loss is added back to estimate the balance at the start of the window.
 * SOL that went into still-open positions is left out of the base, which makes the limit trip earlier, never later.
 */
export function dailyLossTripped(realisedPnlLamports: bigint, solNowLamports: bigint, maxBps: number = RISK_DEFAULTS.maxDailyLossBps): boolean {
  if (realisedPnlLamports >= 0n) return false;
  const loss = -realisedPnlLamports;
  const base = solNowLamports + loss;
  return loss * 10_000n >= base * BigInt(maxBps);
}

/** The on-chain position cost released by selling `sold` of `amount` (same rounding as the program's pro_rata). */
export function costShare(cost: bigint, sold: bigint, amount: bigint): bigint {
  if (amount <= 0n || sold <= 0n) return 0n;
  return (cost * (sold > amount ? amount : sold)) / amount;
}
