import { describe, expect, it } from "vitest";
import { emptyBook, paperBuy, paperSell, paperSummary, parseBook, serializeBook } from "@/lib/copy-trade/paper";
import { leaderStats } from "@/lib/copy-trade/stats";
import type { CopySignal } from "@/lib/copy-trade/parse";

const L = 1_000_000_000n;

describe("paper ledger", () => {
  it("averages cost across buys and realizes against it on sells", () => {
    let b = paperBuy(emptyBook(), { at: 1, mint: "M", label: "a", solIn: L, tokensOut: 100n });
    b = paperBuy(b, { at: 2, mint: "M", label: "a", solIn: L, tokensOut: 100n });
    expect(b.positions[0]).toMatchObject({ tokens: 200n, costLamports: 2n * L });
    b = paperSell(b, { at: 3, mint: "M", label: "a", tokensIn: 100n, solOut: 3n * L / 2n });
    expect(b.realizedLamports).toBe(L / 2n);
    expect(b.positions[0]).toMatchObject({ tokens: 100n, costLamports: L });
    expect(b.spentLamports).toBe(2n * L);
  });
  it("caps a sell at the paper position and closes it", () => {
    let b = paperBuy(emptyBook(), { at: 1, mint: "M", label: "a", solIn: L, tokensOut: 100n });
    b = paperSell(b, { at: 2, mint: "M", label: "a", tokensIn: 400n, solOut: 4n * L });
    expect(b.positions).toHaveLength(0);
    expect(b.realizedLamports).toBe(0n); // 100 of 400 sold → 1 SOL out for 1 SOL cost
  });
  it("ignores sells of tokens it never bought", () => {
    const b = paperSell(emptyBook(), { at: 1, mint: "X", label: "a", tokensIn: 10n, solOut: L });
    expect(b).toEqual(emptyBook());
  });
  it("summarizes, and reports no value when a position cannot be priced", () => {
    const b = paperBuy(emptyBook(), { at: 1, mint: "M", label: "a", solIn: L, tokensOut: 100n });
    expect(paperSummary(b, new Map([["M", 2n * L]])).unrealizedLamports).toBe(L);
    expect(paperSummary(b, new Map([["M", null]])).unrealizedLamports).toBeNull();
  });
  it("round-trips through storage, including labels that look numeric", () => {
    const b = paperBuy(emptyBook(), { at: 1, mint: "M", label: "123n", solIn: L, tokensOut: 5n });
    expect(parseBook(serializeBook(b))).toEqual(b);
    expect(parseBook("{bad")).toEqual(emptyBook());
  });
});

const sig = (o: Partial<CopySignal>): CopySignal => ({ signature: Math.random().toString(), blockTime: 0, side: "buy", mint: "M", decimals: 6, solLamports: "0", tokenAmount: "0", soldShareBps: null, ...o });

describe("leader stats", () => {
  it("scores only positions opened inside the window", () => {
    const s = leaderStats([
      sig({ blockTime: 300, side: "sell", mint: "A", solLamports: String(3n * L), tokenAmount: "100" }),
      sig({ blockTime: 100, side: "buy", mint: "A", solLamports: String(L), tokenAmount: "100" }),
      sig({ blockTime: 200, side: "sell", mint: "B", solLamports: String(L), tokenAmount: "50" }), // no visible buy
      sig({ blockTime: 150, side: "buy", mint: "C", solLamports: String(2n * L), tokenAmount: "10" }),
      sig({ blockTime: 400, side: "sell", mint: "C", solLamports: String(L / 2n), tokenAmount: "5" }),
    ]);
    expect(s).toMatchObject({ trades: 5, buys: 2, sells: 3, tokens: 3, closed: 2, wins: 1, winRate: 0.5 });
    expect(BigInt(s.realizedLamports)).toBe(2n * L - L / 2n); // +2 on A, −0.5 on C
    expect(s.avgHoldSec).toBe(225);
    expect(s).toMatchObject({ from: 100, to: 400 });
  });
  it("handles an empty history", () => expect(leaderStats([])).toMatchObject({ trades: 0, winRate: null, avgHoldSec: null }));
});
