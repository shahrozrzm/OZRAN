import { describe, expect, it } from "vitest";
import { swapSignalFromTx, suggestedBuyLamports, type RawSwapTx } from "@/lib/copy-trade/parse";

const L = "Leader1111111111111111111111111111111111111";
const MINT = "Mint111111111111111111111111111111111111111";
const WSOL = "So11111111111111111111111111111111111111112";
const bal = (mint: string, amount: string, owner = L, decimals = 6) => ({ accountIndex: 1, mint, owner, uiTokenAmount: { amount, decimals } });
const tx = (pre: number, post: number, preT: ReturnType<typeof bal>[], postT: ReturnType<typeof bal>[], err: unknown = null): RawSwapTx => ({
  blockTime: 1,
  meta: { err, fee: 5000, preBalances: [pre], postBalances: [post], preTokenBalances: preT, postTokenBalances: postT },
  transaction: { message: { accountKeys: [{ pubkey: L }] } },
});

describe("copy-trade signals", () => {
  it("detects a buy paid in native SOL (fee excluded)", () => {
    const s = swapSignalFromTx("sig", tx(2_000_005_000, 1_000_000_000, [], [bal(MINT, "500")]), L)!;
    expect(s).toMatchObject({ side: "buy", mint: MINT, solLamports: "1000000000", tokenAmount: "500", soldShareBps: null });
  });

  it("detects a sell received as wrapped SOL and the share of the position sold", () => {
    const s = swapSignalFromTx("sig", tx(1e9, 1e9 - 5000, [bal(MINT, "1000"), bal(WSOL, "0", L, 9)], [bal(MINT, "250"), bal(WSOL, "300000000", L, 9)]), L)!;
    expect(s).toMatchObject({ side: "sell", solLamports: "300000000", tokenAmount: "750", soldShareBps: 7500 });
  });

  it("ignores failed txs, transfers, dust and multi-token swaps", () => {
    expect(swapSignalFromTx("s", tx(2e9, 1e9, [], [bal(MINT, "1")], { err: 1 }), L)).toBeNull();
    expect(swapSignalFromTx("s", tx(1e9, 1e9 - 5000, [], [bal(MINT, "1")]), L)).toBeNull();
    expect(swapSignalFromTx("s", tx(1e9, 1e9 - 105000, [], [bal(MINT, "1")]), L)).toBeNull();
    expect(swapSignalFromTx("s", tx(2e9, 1e9, [], [bal(MINT, "1"), bal("Other11111111111111111111111111111111111111", "2")]), L)).toBeNull();
    expect(swapSignalFromTx("s", tx(2e9, 1e9, [], [bal(MINT, "1", "SomeoneElse1111111111111111111111111111111")]), L)).toBeNull();
  });

  it("sizes buys from the follower's settings, capped by the maximum", () => {
    const f = { sizing: "ratio", fixedLamports: 100n, ratioBps: 1000, maxLamports: 50_000_000n };
    expect(suggestedBuyLamports(f, 200_000_000n)).toBe(20_000_000n);
    expect(suggestedBuyLamports(f, 2_000_000_000n)).toBe(50_000_000n);
    expect(suggestedBuyLamports({ ...f, sizing: "fixed", fixedLamports: 10_000_000n }, 9n)).toBe(10_000_000n);
  });
});
