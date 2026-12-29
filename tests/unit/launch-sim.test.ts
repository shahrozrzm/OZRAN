import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import en from "@/messages/en.json";
import {
  DEFAULT_INPUT, LIMITS, buy, impactRow, run, runScenario, sell, simulate, toCsv, tokensToDrain, validate, vestingSchedule, type SimInput,
} from "@/lib/sim/launch";

const input = (over: Partial<SimInput> = {}): SimInput => ({ ...DEFAULT_INPUT, ...over });
const codes = (raw: unknown) => { const v = validate(raw); return v.ok ? [] : v.errors.map((e) => e.code); };
const close = (a: number, b: number, rel = 1e-9) => expect(Math.abs(a - b)).toBeLessThanOrEqual(Math.abs(b) * rel + 1e-15);

describe("Launch Simulator: validation", () => {
  it("accepts the default configuration", () => {
    expect(validate(DEFAULT_INPUT).ok).toBe(true);
  });

  it("allocations must add up to exactly 100", () => {
    const v = validate(input({ creatorPct: 20 }));
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors).toContainEqual({ field: "allocation", code: "allocationSum", params: { sum: 110 } });
    expect(codes(input({ creatorPct: 0, teamPct: 0, marketingPct: 0, communityPct: 100 }))).toEqual([]);
    expect(codes(input({ creatorPct: 9.99 }))).toContain("allocationSum");
  });

  it("refuses negative, non-numeric, non-integer and too-large values", () => {
    expect(codes(input({ liquiditySol: -1 }))).toContain("negative");
    expect(codes(input({ creatorPct: -10, communityPct: 90 }))).toContain("negative");
    expect(codes({ ...DEFAULT_INPUT, totalSupply: "1000" })).toContain("number");
    expect(codes({ ...DEFAULT_INPUT, totalSupply: Number.NaN })).toContain("number");
    expect(codes({ ...DEFAULT_INPUT, totalSupply: Infinity })).not.toEqual([]);
    expect(codes(input({ buyers: 1.5 }))).toContain("integer");
    expect(codes(input({ buyers: 0 }))).toContain("atLeastOne");
    expect(codes(input({ buyers: LIMITS.maxBuyers + 1 }))).toContain("tooLarge");
    expect(codes(input({ totalSupply: LIMITS.maxSupply * 10 }))).toContain("tooLarge");
    expect(codes(input({ feeBps: 1_001 }))).toContain("tooLarge");
    expect(codes(input({ vestingMonths: 121 }))).toContain("tooLarge");
    expect(codes(input({ name: "x".repeat(33) }))).toContain("tooLong");
    expect(codes(input({ symbol: "<b>" }))).toContain("symbolChars");
    expect(codes(null)).not.toEqual([]);
  });

  it("an empty or unreadable field has an error with a text, whichever field it is (BUG-151)", () => {
    const err = en.launchSim.error as Record<string, string>;
    for (const k of Object.keys(DEFAULT_INPUT) as (keyof SimInput)[]) for (const bad of [Number.NaN, Infinity, undefined, null, {}]) {
      if ((k === "name" || k === "symbol")) continue; // the form always sends text for these
      const c = codes({ ...DEFAULT_INPUT, [k]: bad });
      expect(c.length, `${k} ${bad}`).toBeGreaterThan(0);
      for (const code of c) expect(err[code], `${k} ${bad}: ${code}`).toBeTruthy();
    }
  });

  it("zero supply, price or liquidity are refused with their own codes", () => {
    expect(codes(input({ totalSupply: 0 }))).toContain("zeroSupply");
    expect(codes(input({ initialPriceSol: 0 }))).toContain("zeroPrice");
    expect(codes(input({ liquiditySol: 0 }))).toContain("zeroLiquidity");
    expect(codes(input({ liquidityTokens: 0 }))).toContain("zeroLiquidity");
  });

  it("pool tokens must come out of the community share and match the entered price", () => {
    expect(codes(input({ liquidityTokens: 800_000_000, liquiditySol: 80 }))).toContain("liquidityExceedsCommunity");
    expect(codes(input({ liquiditySol: 31 }))).toContain("priceMismatch"); // 3.3% off
    expect(codes(input({ liquiditySol: 30.2 }))).toEqual([]); // within the 1% tolerance
  });

  it("every error and warning code has an English text", () => {
    const err = en.launchSim.error as Record<string, string>;
    for (const c of ["number", "negative", "tooLarge", "tooLong", "symbolChars", "integer", "atLeastOne", "allocationSum", "zeroSupply", "zeroLiquidity", "liquidityExceedsCommunity", "priceMismatch", "zeroPrice"]) expect(err[c], c).toBeTruthy();
    const warn = en.launchSim.warning as Record<string, string>;
    for (const c of ["thinLiquidity", "smallPool", "highConcentration", "shortVesting", "insiderDrain", "highImpact", "sellPressure"]) expect(warn[c], c).toBeTruthy();
  });
});

describe("Launch Simulator: constant-product math", () => {
  const pool = { sol: 30, tokens: 300_000_000 };

  it("a buy matches the closed form and keeps x*y at least k (fee stays in the pool)", () => {
    const fee = 25, solIn = 5;
    const eff = solIn * (1 - fee / 10_000);
    const r = buy(pool, solIn, fee);
    close(r.out, pool.tokens - (pool.sol * pool.tokens) / (pool.sol + eff));
    expect(r.pool.sol * r.pool.tokens).toBeGreaterThanOrEqual(pool.sol * pool.tokens);
    // Without a fee the product is unchanged.
    const n = buy(pool, solIn, 0);
    close(n.pool.sol * n.pool.tokens, pool.sol * pool.tokens);
  });

  it("a sell matches the closed form and never empties the pool", () => {
    const r = sell(pool, 1e12, 25);
    expect(r.out).toBeLessThan(pool.sol);
    expect(r.pool.sol).toBeGreaterThan(0);
    const s = sell(pool, 10_000_000, 0);
    close(s.out, pool.sol - (pool.sol * pool.tokens) / (pool.tokens + 10_000_000));
  });

  it("price impact and slippage: closed form, ordered, and grow with size", () => {
    const fee = 25;
    const a = impactRow(pool, "buy", 1, fee);
    const eff = 1 * (1 - fee / 10_000);
    // Spot after the buy = (x + 1)^2 / k  ->  impact = ((x+1)/x) * ((x+eff)/x) - 1 (fee stays in the pool).
    close(a.priceImpactPct, ((pool.sol + 1) / pool.sol) * ((pool.sol + eff) / pool.sol) * 100 - 100, 1e-9);
    // Execution vs spot for a fee-free buy is (x + dx)/x: slippage is dx/x, plus the fee.
    close(impactRow(pool, "buy", 1, 0).slippagePct, (1 / pool.sol) * 100, 1e-9);
    expect(a.slippagePct).toBeGreaterThan(impactRow(pool, "buy", 1, 0).slippagePct);
    const sizes = [0.1, 1, 10, 25].map((s) => impactRow(pool, "buy", s, fee).priceImpactPct);
    expect([...sizes].sort((x, y) => x - y)).toEqual(sizes);
    const sells = [1e6, 1e7, 1e8].map((t) => impactRow(pool, "sell", t, fee).priceImpactPct);
    expect([...sells].sort((x, y) => x - y)).toEqual(sells);
    for (const v of sells) expect(v).toBeLessThan(100);
  });

  it("tokens to drain a share of the pool's SOL matches selling them", () => {
    for (const d of [25, 50, 75, 90]) {
      const t = tokensToDrain(pool, d, 25);
      const r = sell(pool, t, 25);
      close(r.out, (pool.sol * d) / 100, 1e-9);
    }
  });
});

describe("Launch Simulator: results", () => {
  it("market cap uses the circulating supply at launch, FDV the total supply", () => {
    const r = simulate(input());
    close(r.priceSol, 1e-7);
    // Unlocked at launch: community 70% + marketing 10% (creator and team vest from 0).
    close(r.circulatingAtLaunch, 800_000_000);
    close(r.marketCapSol, 80);
    close(r.fdvSol, 100);
    close(r.marketCapUsd, 80 * 150);
    close(r.liquidityRatioPct, (60 / 80) * 100);
    expect(r.allocation.reduce((a, x) => a + x.pct, 0)).toBe(100);
    expect(r.allocation.reduce((a, x) => a + x.tokens, 0)).toBe(1e9);
  });

  it("three scenarios: aggressive ends above balanced, balanced above conservative", () => {
    const r = simulate(input());
    const [c, b, a] = r.scenarios;
    expect(r.scenarios.map((s) => s.id)).toEqual(["conservative", "balanced", "aggressive"]);
    expect(c.buySol).toBe(25); expect(c.sellSol).toBe(45);
    expect(a.buySol).toBe(100); expect(a.sellSol).toBe(15);
    expect(a.changePct).toBeGreaterThan(b.changePct);
    expect(b.changePct).toBeGreaterThan(c.changePct);
    for (const s of r.scenarios) {
      expect(s.path[0].priceSol).toBe(r.priceSol);
      expect(s.path).toHaveLength(101);
      expect(s.poolSolEnd).toBeGreaterThan(0);
      expect(s.maxDrawdownPct).toBeGreaterThanOrEqual(0);
    }
  });

  it("only buys raise the price; only sells lower it", () => {
    expect(runScenario(input({ sellVolumeSol: 0 }), "balanced", 1).changePct).toBeGreaterThan(0);
    expect(runScenario(input({ buyVolumeSol: 0 }), "balanced", 1).changePct).toBeLessThan(0);
  });

  it("a sell volume larger than the pool cannot drain it below 1% per round", () => {
    const s = runScenario(input({ buyVolumeSol: 0, sellVolumeSol: 1e7, buyers: 1 }), "conservative", 1);
    expect(s.poolSolEnd).toBeGreaterThan(0);
    expect(s.poolSolEnd).toBeGreaterThanOrEqual(30 * 0.01 * 0.999);
    expect(Number.isFinite(s.changePct)).toBe(true);
  });

  it("vesting: linear monthly for creator and team, at most ~60 rows, all unlocked at the end", () => {
    const v = vestingSchedule(input({ vestingMonths: 12 }));
    expect(v.map((r) => r.month)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    close(v[6].creator, 50_000_000);
    close(v[12].circulatingPct, 100);
    expect(vestingSchedule(input({ vestingMonths: 0 }))).toHaveLength(1);
    close(vestingSchedule(input({ vestingMonths: 0 }))[0].circulatingPct, 100);
    const long = vestingSchedule(input({ vestingMonths: 120 }));
    expect(long.length).toBeLessThanOrEqual(61);
    expect(long.at(-1)!.month).toBe(120);
  });

  it("warnings fire on their thresholds", () => {
    const w = (over: Partial<SimInput>) => simulate(input(over)).warnings.map((x) => x.code);
    // The example configuration is meant to show one warning: in the conservative case sells (45 SOL) beat buys (25 SOL).
    expect(w({})).toEqual(["sellPressure"]);
    expect(w({ sellVolumeSol: 10 })).toEqual([]);
    expect(w({ sellVolumeSol: 10, creatorPct: 25, teamPct: 15, marketingPct: 0, communityPct: 60 })).toContain("highConcentration");
    expect(w({ sellVolumeSol: 10, vestingMonths: 3 })).toContain("shortVesting");
    expect(w({ liquiditySol: 3, liquidityTokens: 30_000_000 })).toEqual(expect.arrayContaining(["smallPool", "thinLiquidity", "highImpact"]));
    expect(w({ sellVolumeSol: 500 })).toContain("sellPressure");
    expect(w({ creatorPct: 30, teamPct: 20, marketingPct: 0, communityPct: 50 })).toContain("insiderDrain");
  });

  it("extreme values stay finite and bounded in size", () => {
    const big = input({
      totalSupply: 1e15, initialPriceSol: 1e-8, liquiditySol: 1e7, liquidityTokens: 1e15, creatorPct: 0, teamPct: 0, marketingPct: 0, communityPct: 100,
      buyVolumeSol: 1e7, sellVolumeSol: 1e7, buyers: 10_000, vestingMonths: 120, feeBps: 1_000,
    });
    const r = run(big);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const s of r.result.scenarios) {
      expect(s.path.length).toBeLessThanOrEqual(201);
      expect(Number.isFinite(s.finalPriceSol)).toBe(true);
    }
    for (const i of r.result.impact) { expect(Number.isFinite(i.priceImpactPct)).toBe(true); expect(Number.isFinite(i.slippagePct)).toBe(true); }
    const tiny = run(input({ totalSupply: 1, initialPriceSol: 1, liquiditySol: 0.5, liquidityTokens: 0.5, creatorPct: 0, teamPct: 0, marketingPct: 0, communityPct: 100, buyVolumeSol: 0, sellVolumeSol: 0, buyers: 1 }));
    expect(tiny.ok).toBe(true);
  });

  it("CSV is numbers and fixed labels only (no user text, no formulas)", () => {
    const r = simulate(input({ name: "=HYPERLINK(\"x\")", symbol: "EVIL" }));
    const csv = toCsv(r);
    expect(csv.split("\n")[0]).toBe("section,metric,value");
    expect(csv).not.toContain("HYPERLINK");
    for (const line of csv.split("\n").slice(1)) expect(line).toMatch(/^[a-z]+,[a-z0-9_.]+,-?[0-9.e+-]+$/);
    expect(csv).toContain("scenario,balanced_change_pct,");
  });
});

describe("POST /api/simulator", async () => {
  const { POST } = await import("@/app/api/simulator/route");
  const { __resetRateLimits } = await import("@/lib/server/rate-limit");
  beforeEach(() => __resetRateLimits());
  const post = (body: string, ip = "1.1.1.1") => POST(new NextRequest("https://ozran.example/api/simulator", { method: "POST", body, headers: { "content-type": "application/json", "x-forwarded-for": ip } }), { params: Promise.resolve({}) });

  it("returns the simulation for a valid configuration", async () => {
    const r = await post(JSON.stringify(DEFAULT_INPUT));
    expect(r.status).toBe(200);
    const body = await r.json();
    const data = body.data ?? body;
    expect(data.scenarios).toHaveLength(3);
    expect(data.marketCapSol).toBeCloseTo(80, 6);
  });

  it("400 with the field errors for an invalid configuration, bad JSON or a body that is too large", async () => {
    const r = await post(JSON.stringify(input({ creatorPct: 50 })));
    expect(r.status).toBe(400);
    expect(JSON.stringify(await r.json())).toContain("allocationSum");
    expect((await post("{not json")).status).toBe(400);
    expect((await post(JSON.stringify({ ...DEFAULT_INPUT, name: "x".repeat(5_000) }))).status).toBe(400);
  });

  it("rate-limits each client to 60 runs a minute", async () => {
    const body = JSON.stringify(DEFAULT_INPUT);
    for (let i = 0; i < 60; i++) expect((await post(body)).status).toBe(200);
    expect((await post(body)).status).toBe(429);
    expect((await post(body, "2.2.2.2")).status).toBe(200);
  });
});
