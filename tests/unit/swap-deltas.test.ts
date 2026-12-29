import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { swapDeltas, type SwapTx } from "@/lib/trade/record";

const NATIVE = "So11111111111111111111111111111111111111112";
const W = "Wa11et1111111111111111111111111111111111111";
const tok = (mint: string, owner: string, amount: string, accountIndex = 1) => ({ accountIndex, mint, owner, uiTokenAmount: { amount, decimals: 6 } });
const tx = (o: Partial<NonNullable<SwapTx["meta"]>>): SwapTx => ({
  meta: { err: null, fee: 5000, preBalances: [1_000_000_000], postBalances: [1_000_000_000], preTokenBalances: [], postTokenBalances: [], ...o },
  transaction: { message: { accountKeys: [{ pubkey: W, signer: true }], instructions: [{ programId: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4" }] } },
});

describe("swapDeltas", () => {
  it("token → token, ignoring a small SOL rent change", () => {
    const d = swapDeltas(tx({ postBalances: [997_955_000], preTokenBalances: [tok("A", W, "500")], postTokenBalances: [tok("A", W, "200"), tok("B", W, "999", 2)] }), W);
    expect(d).toEqual({ inputMint: "A", inAmount: 300n, outputMint: "B", outAmount: 999n });
  });
  it("SOL → token excludes the network fee from the SOL spent", () => {
    const d = swapDeltas(tx({ postBalances: [899_995_000], postTokenBalances: [tok("B", W, "42")] }), W);
    expect(d).toEqual({ inputMint: NATIVE, inAmount: 100_000_000n, outputMint: "B", outAmount: 42n });
  });
  it("token → SOL", () => {
    const d = swapDeltas(tx({ postBalances: [1_049_995_000], preTokenBalances: [tok("A", W, "10")], postTokenBalances: [tok("A", W, "0")] }), W);
    expect(d).toEqual({ inputMint: "A", inAmount: 10n, outputMint: NATIVE, outAmount: 50_000_000n });
  });
  it("ignores balances of other owners and returns null without both legs", () => {
    expect(swapDeltas(tx({ postTokenBalances: [tok("B", "someone", "5")] }), W)).toBeNull();
  });
  const fixture = (n: string) => JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../fixtures/${n}.json`), "utf8"));
  it("derives both legs from a real mainnet Jupiter swap (USDC → SOL)", () => {
    const f = fixture("jupiter-swap");
    expect(swapDeltas(f.tx, f.payer)).toEqual({ inputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", inAmount: 642_936_639n, outputMint: NATIVE, outAmount: 9_764_946_025n });
  });
  it("returns null for a real arbitrage tx where the payer has no spent leg", () => {
    const f = fixture("jupiter-arb-noleg");
    expect(swapDeltas(f.tx, f.payer)).toBeNull();
  });
});
