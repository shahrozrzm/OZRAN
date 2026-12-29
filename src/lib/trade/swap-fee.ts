/**
 * OZRAN swap fee (pure, unit-tested). Charged only when one side of the swap is SOL, as a separate SOL transfer to
 * the treasury that the user sees before signing: `bps` of the SOL spent (buys) or of the SOL quoted out (sells).
 * Token ⇄ token swaps carry no OZRAN fee.
 */
import { NATIVE_MINT } from "@/lib/solana/constants";

/** The highest rate an administrator can set (1 %). While the present rate is not known, room is kept for this one. */
export const MAX_SWAP_FEE_BPS = 100;

/** What /api/trade/fee answers: null when no fee is configured for that network. */
export type SwapFeeConfig = { fee: { bps: number; treasury: string } | null };

/** The rate to keep room for when SOL is spent: the present one, or the highest possible while it is not known. */
export const reserveFeeBps = (config: SwapFeeConfig | null) => (config ? config.fee?.bps ?? 0 : MAX_SWAP_FEE_BPS);

/** Fees under this are not worth a transfer (and would only cost the user more in rent-free dust). */
export const MIN_FEE_LAMPORTS = 1_000n;

export function swapFeeLamports(q: { inputMint: string; outputMint: string; inAmount: string; outAmount: string }, bps: number): bigint {
  if (!Number.isInteger(bps) || bps <= 0) return 0n;
  const solSide = q.inputMint === NATIVE_MINT ? BigInt(q.inAmount) : q.outputMint === NATIVE_MINT ? BigInt(q.outAmount) : 0n;
  const fee = (solSide * BigInt(bps)) / 10_000n;
  return fee >= MIN_FEE_LAMPORTS ? fee : 0n;
}

/**
 * The network refuses a transfer that would leave an account below its minimum balance. The present minimum is asked from
 * the network (329,600 lamports in December 2026). This older, higher one is used while the answer is missing: a fee may
 * then be skipped, but never makes a trade fail.
 */
export const RENT_MIN_FALLBACK = 890_880n;

/**
 * OZRAN fee for a SOL ⇄ token trade through a Raydium CPMM pool (same rule as Jupiter swaps): `bps` of the SOL spent
 * on a buy, or of the SOL quoted out on a sell. Returns 0 when no fee applies, or when the treasury could not receive
 * it (an empty treasury below the network's minimum balance), so the user's trade never fails because of the fee.
 */
export function poolSwapFee(args: { side: "buy" | "sell"; amountIn: bigint; quotedOut: bigint; bps: number; treasuryBalance: bigint | null; rentMin?: bigint }): bigint {
  const fee = swapFeeLamports({
    inputMint: args.side === "buy" ? NATIVE_MINT : "token",
    outputMint: args.side === "buy" ? "token" : NATIVE_MINT,
    inAmount: args.amountIn.toString(),
    outAmount: args.quotedOut.toString(),
  }, args.bps);
  if (fee === 0n) return 0n;
  if ((args.treasuryBalance ?? 0n) + fee < (args.rentMin ?? RENT_MIN_FALLBACK)) return 0n;
  return fee;
}
