/**
 * Amount presets for buy and sell forms (10/25/50/75/100% of the balance, or a custom percentage).
 * Pure and integer-only (base units, percentages in basis points), so no rounding can exceed the balance.
 *
 * SOL is never spent down to zero: `reserve` lamports stay in the wallet for network fees and rent, and any
 * extra cost that is paid on top of the amount (for example the OZRAN fee on a pool buy) is taken out first.
 */
export const PRESET_BPS = [1_000, 2_500, 5_000, 7_500, 10_000] as const;
/** Lamports kept for network fees and rent when spending SOL (0.01 SOL, same as the existing "Max" button). */
export const SOL_FEE_RESERVE = 10_000_000n;
/** Base fee of one signature, in lamports (the priority fee is added separately when known). */
export const BASE_SIGNATURE_FEE = 5_000n;

/** What can actually be spent: the whole token balance, or SOL minus the reserve (never negative). */
export function spendable(balance: bigint, isSol: boolean, reserve: bigint = SOL_FEE_RESERVE): bigint {
  if (balance <= 0n) return 0n;
  if (!isSol) return balance;
  return balance > reserve ? balance - reserve : 0n;
}

/**
 * `bps` (1..10000) of the spendable balance, rounded down. When something is paid on top of the amount at a rate of
 * `extraBps` of it (for example a platform fee), the amount is scaled down so amount + extra still fits.
 */
export function presetAmount(balance: bigint, bps: number, opts: { isSol: boolean; reserve?: bigint; extraBps?: number } = { isSol: false }): bigint {
  if (!Number.isInteger(bps) || bps < 1 || bps > 10_000) return 0n;
  const base = spendable(balance, opts.isSol, opts.reserve);
  const extra = BigInt(Math.max(0, Math.min(10_000, Math.floor(opts.extraBps ?? 0))));
  const share = (base * BigInt(bps)) / 10_000n;
  return extra > 0n ? (share * 10_000n) / (10_000n + extra) : share;
}

/** Parses a custom percentage ("12.5") into basis points, or null when it is not a number in (0, 100]. */
export function parsePercent(s: string): number | null {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s.trim())) return null;
  const bps = Math.round(Number(s) * 100);
  return bps >= 1 && bps <= 10_000 ? bps : null;
}

/** Sell shortcuts on the bonding-curve page: share of the token balance in basis points (25/50/75/100%). */
export const SELL_PRESETS_BPS = [2_500, 5_000, 7_500, 10_000] as const;
export const sellPreset = (balance: bigint, bps: number) => (balance * BigInt(bps)) / 10_000n;
