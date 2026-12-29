import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { HubLiquidity } from "@/components/ozran/market";
import { HubPlan, HubPump } from "@/components/ozran/pump";
import { render } from "../stubs/render";
import { OZRN_CHECKS, PRE_LAUNCH_CHECKS, TOKENOMICS, UTILITIES, tradingOpen, type OzrnOnChain, type OzrnState } from "@/lib/ozrn";
import { evaluateOzrn, ozrnState } from "@/lib/server/ozrn";
import { decodePumpCurve, readPumpCurve } from "@/lib/server/pump";
import { parseTrades } from "@/lib/market/gt-ohlcv";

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

/** First 49 bytes of two real curve accounts, read from Mainnet on 2026-12-26: one still selling, one sold out. */
const SELLING = "F7f4N2DYrGC9takvL28BAJ0JcpASAAAAvR2X451wAACdXU6UCwAAAACAxqR+jQMAAA==", SOLD_OUT = "F7f4N2DYrGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAxqR+jQMAAQ==";
const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";

describe("$OZRN on pump.fun", () => {
  it("reads the share sold and the end of the curve from real accounts", () => {
    expect(decodePumpCurve(Buffer.from(SELLING, "base64"))).toEqual({ complete: false, soldPct: 84.3 });
    expect(decodePumpCurve(Buffer.from(SOLD_OUT, "base64"))).toEqual({ complete: true, soldPct: 100 });
  });

  it("gives no share for another kind of curve and nothing for a short account", () => {
    const odd = Buffer.from(SELLING, "base64");
    odd.writeBigUInt64LE(900_000_000_000_000n, 24);
    expect(decodePumpCurve(odd)).toEqual({ complete: false, soldPct: null });
    expect(decodePumpCurve(odd.subarray(0, 48))).toBeNull();
  });

  it("asks for the curve address of the mint and accepts only an account of pump.fun", async () => {
    const asked: string[] = [];
    let value: unknown = { owner: PUMP, data: [SELLING, "base64"] };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => { asked.push(JSON.parse(String(init.body)).params[0]); return Response.json({ jsonrpc: "2.0", id: 1, result: { value } }); }));
    expect(await readPumpCurve("5H9oGHsMbsKN7SNUsYLCdBKYHzbAcN2VNd699SF9pump")).toMatchObject({ complete: false });
    expect(asked).toEqual(["8tL2MX1f46r211p1bbNyz2BkhZcXdUtNohxZqieyC8VT"]);
    value = { owner: "11111111111111111111111111111111", data: [SELLING, "base64"] };
    expect(await readPumpCurve(MINT)).toBeNull();
    value = null;
    expect(await readPumpCurve(MINT)).toBeNull();
  });

  it("tells 'not on pump.fun' apart from 'could not be read'", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    expect((await ozrnState(MINT)).pump).toBeUndefined();
    expect((await ozrnState(null)).pump).toBeUndefined();
  });

  it("shows the plan before launch, and the link and the state after it", () => {
    const show = (mint: string, pump: OzrnState["pump"], waiting = false) => render(createElement(HubPump, { mint, pump, waiting }));
    const before = render(createElement(HubPlan));
    expect(before.html).not.toContain("pump.fun");
    expect(before.html.match(/<li class="card/g)).toHaveLength(3);
    const selling = show(MINT, { complete: false, soldPct: 84.3 });
    expect(selling.html).toContain(`href="https://pump.fun/coin/${MINT}"`);
    expect(selling.cell("pump-sold")).toBe("84.3%");
    expect(show(MINT, { complete: true, soldPct: 100 }).html).toContain("The curve is sold out");
    const odd = show(MINT, { complete: false, soldPct: null });
    expect(odd.cell("pump-sold")).toBeUndefined();
    expect(odd.html).not.toContain("progressbar");
    // Down or loading: never a made-up state; the way to the token stays when it is down.
    const down = show(MINT, undefined);
    expect(down.html).toContain("could not be read now");
    expect(down.html).toContain("pump.fun/coin/");
    expect(show(MINT, undefined, true).html).not.toContain("could not be read now");
  });

  it("does not call the curve a pool", () => {
    const pair = { dex: "pumpfun", pairAddress: MINT, url: "https://dexscreener.com/solana/x", baseSymbol: "OZRN", quoteSymbol: "SOL", quoteAddress: MINT, priceUsd: 1, liquidityUsd: null, volume24h: 5, buys24h: 1, sells24h: 1, createdAt: null, labels: [] };
    const feed = { data: { pairs: [pair, { ...pair, dex: "pumpswap", liquidityUsd: 5000 }], pairsAvailable: true }, error: null, refresh: () => {} } as unknown as Parameters<typeof HubLiquidity>[0]["feed"];
    const after = render(createElement(HubLiquidity, { mint: MINT, feed, onCurve: false })).html;
    expect(after).toContain("pumpswap");
    expect(after).not.toContain(">pumpfun<");
    expect(render(createElement(HubLiquidity, { mint: MINT, feed, onCurve: true })).html).toContain("only when the curve is sold out");
  });
});

describe("$OZRN page content", () => {
  it("shows the owner's allocation, which adds up, with only the treasury locked", () => {
    expect(TOKENOMICS.allocations.map((a) => [a.key, a.percent, a.locked])).toEqual([["community", 70, false], ["treasury", 10, true], ["team", 20, false]]);
    expect(TOKENOMICS.allocations.reduce((n, a) => n + a.percent, 0)).toBe(100);
    expect([TOKENOMICS.supply, TOKENOMICS.lockMonths]).toEqual([1_000_000_000, 24]);
  });

  it("shows no live use until that is true", () => {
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
