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
