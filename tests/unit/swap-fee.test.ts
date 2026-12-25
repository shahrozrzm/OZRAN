import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { MAX_SWAP_FEE_BPS, MIN_FEE_LAMPORTS, poolSwapFee, reserveFeeBps, swapFeeLamports } from "@/lib/trade/swap-fee";
import { presetAmount, SOL_FEE_RESERVE } from "@/lib/trade/amount-presets";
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

describe("poolSwapFee (Raydium CPMM trades built in the browser)", () => {
  const base = { amountIn: 10_000_000n, quotedOut: 5_000_000n, bps: 30, treasuryBalance: 50_000_000n };
  it("charges bps of the SOL spent on a buy and of the SOL quoted out on a sell", () => {
    expect(poolSwapFee({ ...base, side: "buy" })).toBe(30_000n); // 0.3% of 0.01 SOL
    expect(poolSwapFee({ ...base, side: "sell", amountIn: 900_000_000_000n, quotedOut: 98_840_576n })).toBe(296_521n);
  });
  it("charges nothing with no rate, a negative or fractional rate, or below the dust floor", () => {
    expect(poolSwapFee({ ...base, side: "buy", bps: 0 })).toBe(0n);
    expect(poolSwapFee({ ...base, side: "buy", bps: -5 })).toBe(0n);
    expect(poolSwapFee({ ...base, side: "buy", bps: 2.5 })).toBe(0n);
    expect(poolSwapFee({ ...base, side: "buy", amountIn: 100_000n })).toBe(0n); // 300 lamports < 1,000
  });
  it("skips a small fee an empty treasury could not receive, so the trade does not fail", () => {
    expect(poolSwapFee({ ...base, side: "buy", treasuryBalance: 0n })).toBe(0n);
    expect(poolSwapFee({ ...base, side: "buy", treasuryBalance: null })).toBe(0n);
    expect(poolSwapFee({ ...base, side: "buy", amountIn: 1_000_000_000n, treasuryBalance: 0n })).toBe(3_000_000n); // above rent minimum on its own
  });
  it("goes by the network's present minimum balance once it is known (CR-21)", () => {
    const fee = { ...base, side: "buy" as const, amountIn: 200_000_000n, treasuryBalance: 0n }; // 600,000 lamports
    expect(poolSwapFee(fee)).toBe(0n);
    expect(poolSwapFee({ ...fee, rentMin: 329_600n })).toBe(600_000n);
    expect(poolSwapFee({ ...fee, amountIn: 100_000_000n, rentMin: 329_600n })).toBe(0n);
  });
});

describe("MAX leaves room for the fee paid on top (CR-06)", () => {
  const balance = 2_000_000_000n;
  const max = (bps: number) => presetAmount(balance, 10_000, { isSol: true, extraBps: bps });
  const fee = (amount: bigint, bps: number) => swapFeeLamports({ inputMint: SOL, outputMint: TOK, inAmount: amount.toString(), outAmount: "0" }, bps);
  it("at the present rate, the amount, its fee and the network reserve fit in the balance", () => {
    const bps = reserveFeeBps({ fee: { bps: 30, treasury: "T" } });
    expect(bps).toBe(30);
    const amount = max(bps), total = amount + fee(amount, bps) + SOL_FEE_RESERVE;
    expect(total).toBeLessThanOrEqual(balance);
    expect(balance - total).toBeLessThan(10n); // and nothing more is held back
  });
  it("keeps room for the highest possible rate while the rate is unknown, and none when there is no fee", () => {
    expect(reserveFeeBps(null)).toBe(MAX_SWAP_FEE_BPS);
    expect(max(reserveFeeBps(null)) + fee(max(reserveFeeBps(null)), MAX_SWAP_FEE_BPS) + SOL_FEE_RESERVE).toBeLessThanOrEqual(balance);
    expect(reserveFeeBps({ fee: null })).toBe(0);
    expect(max(0)).toBe(balance - SOL_FEE_RESERVE);
  });
});
