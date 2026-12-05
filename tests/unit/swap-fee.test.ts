import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { swapFeeLamports, MIN_FEE_LAMPORTS } from "@/lib/trade/swap-fee";
import { feeTransferLamports, type SwapTx } from "@/lib/trade/record";

const SOL = "So11111111111111111111111111111111111111112";
const TOK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

describe("swap fee", () => {
  it("takes bps of the SOL spent on a buy", () => {
    expect(swapFeeLamports({ inputMint: SOL, outputMint: TOK, inAmount: "1000000000", outAmount: "5" }, 30)).toBe(3_000_000n);
  });
  it("takes bps of the SOL quoted on a sell", () => {
    expect(swapFeeLamports({ inputMint: TOK, outputMint: SOL, inAmount: "5", outAmount: "2000000000" }, 30)).toBe(6_000_000n);
  });
  it("charges nothing on token-to-token swaps, zero bps or dust", () => {
    expect(swapFeeLamports({ inputMint: USDC, outputMint: TOK, inAmount: "1000000000", outAmount: "5" }, 30)).toBe(0n);
    expect(swapFeeLamports({ inputMint: SOL, outputMint: TOK, inAmount: "1000000000", outAmount: "5" }, 0)).toBe(0n);
    expect(swapFeeLamports({ inputMint: SOL, outputMint: TOK, inAmount: "100000", outAmount: "5" }, 30)).toBe(0n); // 300 lamports < minimum
    expect(MIN_FEE_LAMPORTS).toBe(1000n);
  });
});

describe("fee detection from the chain", () => {
  const tx = (ixs: SwapTx["transaction"]["message"]["instructions"]): SwapTx => ({ meta: null, transaction: { message: { accountKeys: [], instructions: ixs } } });
  const transfer = (source: string, destination: string, lamports: number) => ({ programId: "11111111111111111111111111111111", program: "system", parsed: { type: "transfer", info: { source, destination, lamports } } });
  it("counts only transfers from the payer to the treasury", () => {
    expect(feeTransferLamports(tx([{ programId: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4" }, transfer("P", "T", 3_000_000), transfer("P", "X", 9), transfer("Q", "T", 7)]), "P", "T")).toBe(3_000_000n);
    expect(feeTransferLamports(tx([{ programId: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4" }]), "P", "T")).toBe(0n);
  });
});
