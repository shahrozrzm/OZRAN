import { describe, expect, it } from "vitest";
import type { PoolState } from "@/lib/solana/cpmm";
import { SCREEN_DEFAULTS, blockedReason, roundTripLossBps, screenPool } from "@/lib/copy-trade/screens";

const SOL = 1_000_000_000n;
const NOW = 1_800_000_000;
// 0.25 % trade fee, as Raydium's default CPMM config.
const state = (reserveSol: bigint, reserveToken: bigint, openTime = BigInt(NOW - 3600), creatorFeeRate = 0n): PoolState => ({
  pool: { enableCreatorFee: creatorFeeRate > 0n, openTime } as PoolState["pool"],
  config: { tradeFeeRate: 2500n, creatorFeeRate } as PoolState["config"],
  reserve0: reserveSol, reserve1: reserveToken, reserveSol, reserveToken, solIs0: true,
});

describe("copy-trade pre-buy screens", () => {
  it("keeps the owner-approved floors", () => {
    expect(SCREEN_DEFAULTS.mainnet.minLiquidityLamports).toBe(5n * SOL);
    expect(SCREEN_DEFAULTS.mainnet.minPoolAgeSec).toBe(600);
    expect(SCREEN_DEFAULTS.devnet.minPoolAgeSec).toBe(600);
  });

  it("passes a deep, old pool", () => {
    expect(screenPool(state(100n * SOL, 1_000_000_000n), SOL / 10n, "mainnet", NOW)).toBeNull();
  });

  it("refuses a pool below the liquidity floor", () => {
    expect(screenPool(state(4n * SOL, 1_000_000n), SOL / 100n, "mainnet", NOW)).toBe("lowLiquidity");
    // The same pool passes the lower Devnet floor.
    expect(screenPool(state(4n * SOL, 1_000_000n), SOL / 100n, "devnet", NOW)).toBeNull();
  });

  it("refuses a pool opened less than 10 minutes ago", () => {
    expect(screenPool(state(100n * SOL, 1_000_000n, BigInt(NOW - 599)), SOL / 100n, "mainnet", NOW)).toBe("newPool");
    expect(screenPool(state(100n * SOL, 1_000_000n, BigInt(NOW - 600)), SOL / 100n, "mainnet", NOW)).toBeNull();
  });

  it("measures the round trip as the fees of both legs", () => {
    // 0.25 % trade fee in and out: just under 0.5 % at any size (impact cancels out; the sell fee is taken in tokens).
    for (const amount of [SOL / 100n, 3n * SOL]) {
      const loss = roundTripLossBps(state(10n * SOL, 1_000_000_000n), amount)!;
      expect(loss).toBeGreaterThanOrEqual(40);
      expect(loss).toBeLessThan(55);
    }
    // A 6 % creator fee on top makes the round trip cost over 10 %: refused.
    expect(screenPool(state(100n * SOL, 1_000_000_000n, BigInt(NOW - 3600), 60_000n), SOL / 10n, "mainnet", NOW)).toBe("roundTrip");
  });

  it("refuses when there is no quote", () => {
    expect(roundTripLossBps(state(10n * SOL, 0n), SOL)).toBeNull();
    expect(screenPool(state(10n * SOL, 0n), SOL, "mainnet", NOW)).toBe("roundTrip");
  });
});

describe("copy-trade block-list", () => {
  const blocks = [
    { kind: "leader", value: "L1", network: null },
    { kind: "mint", value: "M1", network: "mainnet" },
  ];
  it("blocks a listed leader on every network", () => {
    expect(blockedReason(blocks, "devnet", "L1", "X")).toBe("blockedLeader");
    expect(blockedReason(blocks, "mainnet", "L1", "X")).toBe("blockedLeader");
  });
  it("blocks a token only on its network", () => {
    expect(blockedReason(blocks, "mainnet", "L2", "M1")).toBe("blockedMint");
    expect(blockedReason(blocks, "devnet", "L2", "M1")).toBeNull();
  });
  it("does not confuse a leader entry with a token entry", () => {
    expect(blockedReason(blocks, "mainnet", "M1", "L1")).toBeNull();
  });
});
