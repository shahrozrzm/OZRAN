import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __clearCache } from "@/lib/market/cache";
import { __setRetryPause } from "@/lib/market/http";
import { getChart, poolOf } from "@/lib/market";
import { parseLargestPool } from "@/lib/market/gt-ohlcv";
import { tokenTrades } from "@/lib/server/token-trades";

/** BUG-092: one refusal of the pool list (DexScreener) took the chart and the trades away with a 502. */
const MINT = "So11111111111111111111111111111111111111112";
const POOL = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
const SMALL = "8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj";
const pools = { data: [{ attributes: { address: SMALL, reserve_in_usd: "10.5" } }, { attributes: { address: POOL, reserve_in_usd: "900.1" } }, { attributes: { address: "not an address", reserve_in_usd: "99999" } }] };
const candles = { data: { attributes: { ohlcv_list: [[1_800_000_000, 1, 2, 0.5, 1.5, 10]] } } };
const trades = { data: [{ attributes: { tx_hash: "sig", tx_from_address: SMALL, kind: "buy", to_token_amount: "3", volume_in_usd: "6", block_timestamp: "2026-12-27T09:00:00Z" } }] };

let refuse: RegExp[] = [];
const asked: string[] = [];
beforeEach(() => {
  __clearCache(); refuse = []; asked.length = 0;
  __setRetryPause(async () => {});
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    asked.push(u);
    if (refuse.some((r) => r.test(u))) return new Response("{}", { status: 429 });
    const body = u.includes("dexscreener") ? [{ chainId: "solana", dexId: "raydium", url: "", pairAddress: POOL, baseToken: { address: MINT, name: "", symbol: "" }, quoteToken: { address: MINT, name: "", symbol: "" }, liquidity: { usd: 5 } }]
      : u.includes("/ohlcv/") ? candles : u.includes("/trades") ? trades : pools;
    return new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); __setRetryPause(null); });

describe("the pool behind the chart and the trades", () => {
  it("comes from the second source when the first one refuses", async () => {
    refuse = [/dexscreener/];
    expect(await poolOf(MINT)).toBe(POOL);
    expect((await getChart(MINT, "1h")).candles).toHaveLength(1);
    expect((await tokenTrades(MINT)).trades).toHaveLength(1);
  });
  it("is kept: the chart and the trades ask for it once", async () => {
    await getChart(MINT, "1h"); await tokenTrades(MINT); await getChart(MINT, "5m");
    expect(asked.filter((u) => u.includes("dexscreener"))).toHaveLength(1);
  });
  it("lets the browser ask when every source refuses the site, with no made-up data", async () => {
    refuse = [/./];
    expect(await getChart(MINT, "1h")).toMatchObject({ candles: [], clientFetch: true, pool: undefined });
    expect(await tokenTrades(MINT)).toEqual({ pool: null, trades: [], clientFetch: true });
  });
  it("hands over the pool when only the trades are refused, and does not keep the refusal", async () => {
    refuse = [/\/trades/];
    expect(await tokenTrades(MINT)).toEqual({ pool: POOL, trades: [], clientFetch: true });
    refuse = [];
    expect(await tokenTrades(MINT)).toMatchObject({ pool: POOL, trades: [{ signature: "sig" }] });
  });
  it("picks the pool with the most liquidity and drops odd rows", () => {
    expect(parseLargestPool(pools)).toBe(POOL);
    expect(parseLargestPool({ data: [] })).toBeNull();
    expect(() => parseLargestPool({ error: "x" })).toThrow();
  });
});
