import { afterEach, describe, expect, it, vi } from "vitest";
import { OZRN_CHECKS, PRE_LAUNCH_CHECKS, TOKENOMICS, UTILITIES, tradingOpen, type OzrnOnChain } from "@/lib/ozrn";
import { evaluateOzrn, ozrnState } from "@/lib/server/ozrn";
import { parseTrades } from "@/lib/server/token-trades";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const chain: OzrnOnChain = { program: "SPL_TOKEN", decimals: 6, supply: "1000000000000000", mintAuthority: null, freezeAuthority: null, updateAuthority: null, name: "OZRAN", symbol: "OZRN", uri: null };
const good = { mint: MINT, mainnet: true, authorized: true, onChain: chain, poolLiquidityUsd: 5000, route: true };

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("$OZRN launch checks", () => {
  it("opens trading only when every check passes", () => {
    expect(tradingOpen(evaluateOzrn(good))).toBe(true);
    const failing: [string, Partial<typeof good> | Record<string, unknown>][] = [
      ["mainnet", { mainnet: false }], ["authorized", { authorized: false }], ["mintOnChain", { onChain: null }],
      ["metadata", { onChain: { ...chain, symbol: "FAKE" } }], ["noMintAuthority", { onChain: { ...chain, mintAuthority: MINT } }],
      ["noFreezeAuthority", { onChain: { ...chain, freezeAuthority: MINT } }], ["pool", { poolLiquidityUsd: 0 }], ["pool", { poolLiquidityUsd: null }], ["route", { route: false }],
    ];
    for (const [check, change] of failing) {
      const c = evaluateOzrn({ ...good, ...change } as typeof good);
      expect(c[check as keyof typeof c], check).toBe(false);
      expect(tradingOpen(c), check).toBe(false);
    }
  });

  it("treats anything it could not read as not passed", () => {
    const c = evaluateOzrn({ ...good, onChain: undefined, poolLiquidityUsd: undefined, route: undefined });
    expect(c).toMatchObject({ mintOnChain: null, metadata: null, noMintAuthority: null, noFreezeAuthority: null, pool: null, route: null });
    expect(tradingOpen(c)).toBe(false);
  });

  it("before launch stays closed and calls no provider, even with the flags on", async () => {
    vi.stubEnv("OZRN_TRADING_ENABLED", "true");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const s = await ozrnState(null);
    expect(fetch).not.toHaveBeenCalled();
    expect(s).toMatchObject({ mint: null, tradingOpen: false, onChain: null, checks: { mintSet: false, authorized: true, mintOnChain: false, pool: false, route: false } });
    expect(tradingOpen(PRE_LAUNCH_CHECKS)).toBe(false);
  });

  it("with every provider down reports unknown and stays closed", async () => {
    vi.stubEnv("OZRN_TRADING_ENABLED", "true");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    const s = await ozrnState(MINT);
    expect(s.tradingOpen).toBe(false);
    expect(s.checks).toMatchObject({ mintSet: true, mintOnChain: null, route: null });
  });
});

describe("$OZRN page content", () => {
  it("shows no approved tokenomics and no live use until that is true", () => {
    expect(TOKENOMICS).toBeNull();
    expect(UTILITIES.every((u) => u.status === "notAvailable")).toBe(true);
    expect(OZRN_CHECKS).toHaveLength(9);
  });

  it("drops trades with missing or odd fields instead of filling them in", () => {
    const row = { tx_hash: "sig", tx_from_address: "w", kind: "buy", from_token_amount: "1.5", to_token_amount: "300", volume_in_usd: "210", block_timestamp: "2026-12-01T00:00:00Z" };
    expect(parseTrades({ data: [{ attributes: row }, { attributes: { ...row, kind: "sell", volume_in_usd: undefined } }, { attributes: { ...row, tx_hash: undefined } }, { attributes: { ...row, kind: "swap" } }, { attributes: { ...row, to_token_amount: "x" } }, {}] })).toEqual([
      { signature: "sig", kind: "buy", amount: 300, usd: 210, wallet: "w", time: row.block_timestamp },
      { signature: "sig", kind: "sell", amount: 1.5, usd: null, wallet: "w", time: row.block_timestamp },
    ]);
    expect(parseTrades({})).toEqual([]);
  });
});
