/**
 * OZRAN swap fee (pure, unit-tested). Charged only when one side of the swap is SOL, as a separate SOL transfer to
 * the treasury that the user sees before signing: `bps` of the SOL spent (buys) or of the SOL quoted out (sells).
 * Token ⇄ token swaps carry no OZRAN fee.
 */
import { NATIVE_MINT } from "@/lib/solana/constants";

/** Fees under this are not worth a transfer (and would only cost the user more in rent-free dust). */
export const MIN_FEE_LAMPORTS = 1_000n;

export function swapFeeLamports(q: { inputMint: string; outputMint: string; inAmount: string; outAmount: string }, bps: number): bigint {
  if (!Number.isInteger(bps) || bps <= 0) return 0n;
  const solSide = q.inputMint === NATIVE_MINT ? BigInt(q.inAmount) : q.outputMint === NATIVE_MINT ? BigInt(q.outAmount) : 0n;
  const fee = (solSide * BigInt(bps)) / 10_000n;
  return fee >= MIN_FEE_LAMPORTS ? fee : 0n;
}

/** Rent-exempt minimum of a plain system account: a transfer that would leave the treasury below it is refused on-chain. */
export const RENT_EXEMPT_MIN_LAMPORTS = 890_880n;

/**
 * OZRAN fee for a SOL ⇄ token trade through a Raydium CPMM pool (same rule as Jupiter swaps): `bps` of the SOL spent
 * on a buy, or of the SOL quoted out on a sell. Returns 0 when no fee applies, or when the treasury could not receive
 * it (an empty treasury below the rent-exempt minimum), so the user's trade never fails because of the fee.
 */
export function poolSwapFee(args: { side: "buy" | "sell"; amountIn: bigint; quotedOut: bigint; bps: number; treasuryBalance: bigint | null }): bigint {
  const fee = swapFeeLamports({
    inputMint: args.side === "buy" ? NATIVE_MINT : "token",
    outputMint: args.side === "buy" ? "token" : NATIVE_MINT,
    inAmount: args.amountIn.toString(),
    outAmount: args.quotedOut.toString(),
  }, args.bps);
  if (fee === 0n) return 0n;
  if (fee < RENT_EXEMPT_MIN_LAMPORTS && (args.treasuryBalance ?? 0n) + fee < RENT_EXEMPT_MIN_LAMPORTS) return 0n;
  return fee;
}
