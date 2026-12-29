import { describe, expect, it } from "vitest";
import { computePositions, curveTradeToPnl, spotValue, swapToPnl, unrealized, type PnlTrade } from "@/lib/trade/pnl";

const SOL = "So11111111111111111111111111111111111111112";
const A = "MintA111111111111111111111111111111111111111";
const t = (at: string, side: "buy" | "sell", sol: bigint, tokens: bigint, over: Partial<PnlTrade> = {}): PnlTrade => ({ network: "devnet", mint: A, at, side, sol, tokens, ...over });

describe("computePositions (average cost)", () => {
  it("buy then sell part: realized against the average cost", () => {
    const [p] = computePositions([
      t("2026-12-01T00:00:00Z", "buy", 1_000n, 100n),
      t("2026-12-02T00:00:00Z", "buy", 3_000n, 100n), // average cost 20 per token
      t("2026-12-03T00:00:00Z", "sell", 1_500n, 50n), // cost out 1000, proceeds 1500
    ]);
    expect(p.realized).toBe(500n);
    expect(p.held).toBe(150n);
    expect(p.cost).toBe(3_000n);
    expect(p.spent).toBe(4_000n);
    expect(p.received).toBe(1_500n);
    expect([p.buys, p.sells, p.incomplete]).toEqual([2, 1, false]);
  });

  it("selling everything leaves no cost and no held tokens", () => {
    const [p] = computePositions([t("2026-12-01T00:00:00Z", "buy", 2_000n, 100n), t("2026-12-02T00:00:00Z", "sell", 1_200n, 100n)]);
    expect([p.realized, p.held, p.cost]).toEqual([-800n, 0n, 0n]);
  });

  it("applies trades in time order, whatever order they arrive in", () => {
    const [p] = computePositions([t("2026-12-02T00:00:00Z", "sell", 1_500n, 50n), t("2026-12-01T00:00:00Z", "buy", 1_000n, 100n)]);
    expect([p.realized, p.held, p.incomplete]).toEqual([1_000n, 50n, false]);
  });

  it("a sell larger than the recorded position counts only the recorded part and is marked incomplete", () => {
    const [p] = computePositions([t("2026-12-01T00:00:00Z", "buy", 1_000n, 100n), t("2026-12-02T00:00:00Z", "sell", 3_000n, 200n)]);
    // 100 of the 200 sold have a known cost: proceeds for them 1500, cost 1000.
    expect([p.realized, p.held, p.incomplete]).toEqual([500n, 0n, true]);
  });

  it("a sell with no recorded buy has no known cost: no realized P&L, marked incomplete", () => {
    const [p] = computePositions([t("2026-12-02T00:00:00Z", "sell", 3_000n, 200n)]);
    expect([p.realized, p.received, p.incomplete]).toEqual([0n, 3_000n, true]);
  });

  it("keeps networks and mints apart", () => {
    const ps = computePositions([
      t("2026-12-01T00:00:00Z", "buy", 1_000n, 100n),
      t("2026-12-01T00:00:00Z", "buy", 5_000n, 100n, { network: "mainnet" }),
      t("2026-12-01T00:00:00Z", "buy", 7_000n, 100n, { mint: "MintB" }),
    ]);
    expect(ps.map((p) => `${p.network}:${p.mint}:${p.cost}`).sort()).toEqual([`devnet:${A}:1000`, "devnet:MintB:7000", `mainnet:${A}:5000`]);
  });

  it("ignores empty trades", () => {
    expect(computePositions([t("2026-12-01T00:00:00Z", "buy", 1_000n, 0n)])).toEqual([]);
  });
});

describe("unrealized and spot value", () => {
  it("values held tokens at the reserves' spot price", () => {
    expect(spotValue(50n, 2_000n, 100n)).toBe(1_000n);
    expect(unrealized({ held: 50n, cost: 800n }, { solReserve: 2_000n, tokenReserve: 100n })).toBe(200n);
  });
  it("is unknown without a price, and zero with nothing held", () => {
    expect(unrealized({ held: 50n, cost: 800n }, null)).toBeNull();
    expect(unrealized({ held: 50n, cost: 800n }, { solReserve: 0n, tokenReserve: 100n })).toBeNull();
    expect(unrealized({ held: 0n, cost: 0n }, null)).toBe(0n);
  });
});

describe("record conversions", () => {
  it("curve buy costs SOL into the curve plus fees; a sell receives gross minus fees", () => {
    const base = { network: "devnet" as const, mint: A, at: "2026-12-01T00:00:00Z", tokenAmount: 10n, platformFee: 10n, creatorFee: 5n };
    expect(curveTradeToPnl({ ...base, isBuy: true, solAmount: 1_000n })).toMatchObject({ side: "buy", sol: 1_015n, tokens: 10n });
    expect(curveTradeToPnl({ ...base, isBuy: false, solAmount: 1_000n })).toMatchObject({ side: "sell", sol: 985n, tokens: 10n });
  });
  it("a SOL swap adds the OZRAN service fee back; token-to-token swaps are left out", () => {
    const base = { network: "devnet" as const, at: "2026-12-01T00:00:00Z", serviceFee: 20n };
    expect(swapToPnl({ ...base, inputMint: SOL, outputMint: A, inAmount: 1_000n, outAmount: 50n }, SOL)).toMatchObject({ side: "buy", mint: A, sol: 1_020n, tokens: 50n });
    expect(swapToPnl({ ...base, inputMint: A, outputMint: SOL, inAmount: 50n, outAmount: 1_000n }, SOL)).toMatchObject({ side: "sell", mint: A, sol: 980n, tokens: 50n });
    expect(swapToPnl({ ...base, inputMint: A, outputMint: "MintB", inAmount: 50n, outAmount: 60n }, SOL)).toBeNull();
  });
});
