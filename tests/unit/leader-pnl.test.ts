import { describe, expect, it } from "vitest";
import { leaderPnl } from "@/lib/copy-trade/leader-pnl";

const row = (leader: string, side: string, status: string, lamports: bigint, pnl: bigint | null = null) => ({ leader, side, status, lamports, pnlLamports: pnl });

describe("results by leader", () => {
  it("sums confirmed buys and realised sells per leader, ignoring everything not confirmed", () => {
    const got = leaderPnl([
      row("A", "buy", "CONFIRMED", 100n), row("A", "buy", "CONFIRMED", 50n), row("A", "sell", "CONFIRMED", 0n, -20n),
      row("A", "buy", "FAILED", 999n), row("A", "sell", "SENT", 0n, 500n), row("A", "buy", "SKIPPED", 0n),
      row("B", "buy", "CONFIRMED", 10n), row("B", "sell", "CONFIRMED", 0n, 30n), row("B", "sell", "CONFIRMED", 0n, null),
    ]);
    expect(got).toEqual([
      { leader: "B", buys: 1, sells: 2, spentLamports: 10n, realisedLamports: 30n },
      { leader: "A", buys: 2, sells: 1, spentLamports: 150n, realisedLamports: -20n },
    ]);
  });
  it("is empty without confirmed trades", () => {
    expect(leaderPnl([row("A", "buy", "SENT", 1n)])).toEqual([]);
  });
});
