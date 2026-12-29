/**
 * OZRAN Launch Simulator engine. SIMULATION ONLY: nothing here touches a chain, a wallet or funds.
 *
 * Liquidity model: a constant-product pool (x · y = k, as Raydium CPMM and Uniswap v2 use), with the trade fee taken
 * from the input amount. Real execution differs: other traders, MEV, fee tiers, routing and price moves before the
 * trade are not modelled. Results are hypothetical and are not market predictions.
 *
 * Pure and isomorphic: the page calls it on every input change, the API validates and runs the same code.
 */
import { z } from "zod";

export const LIMITS = { maxSupply: 1e15, maxSol: 1e7, maxBuyers: 10_000, maxVestingMonths: 120, maxFeeBps: 1_000 } as const;
/** Price consistency tolerance between the entered price and the pool's opening price. */
export const PRICE_TOLERANCE = 0.01;

const num = (max: number) => z.number({ error: "number" }).refine(Number.isFinite, "number").min(0, "negative").max(max, "tooLarge");

export const simInputSchema = z.object({
  name: z.string().trim().max(32, "tooLong"),
  symbol: z.string().trim().max(10, "tooLong").regex(/^[A-Za-z0-9$._-]*$/, "symbolChars"),
  totalSupply: num(LIMITS.maxSupply),
  initialPriceSol: num(1e6),
  liquiditySol: num(LIMITS.maxSol),
  liquidityTokens: num(LIMITS.maxSupply),
  creatorPct: num(100),
  communityPct: num(100),
  marketingPct: num(100),
  teamPct: num(100),
  vestingMonths: z.number({ error: "number" }).int("integer").min(0, "negative").max(LIMITS.maxVestingMonths, "tooLarge"),
  buyVolumeSol: num(LIMITS.maxSol),
  sellVolumeSol: num(LIMITS.maxSol),
  buyers: z.number({ error: "number" }).int("integer").min(1, "atLeastOne").max(LIMITS.maxBuyers, "tooLarge"),
  feeBps: z.number({ error: "number" }).int("integer").min(0, "negative").max(LIMITS.maxFeeBps, "tooLarge"),
  solUsd: num(1e6),
});
export type SimInput = z.infer<typeof simInputSchema>;

export type SimErrorCode =
  | "number" | "negative" | "tooLarge" | "tooLong" | "symbolChars" | "integer" | "atLeastOne"
  | "allocationSum" | "zeroSupply" | "zeroLiquidity" | "liquidityExceedsCommunity" | "priceMismatch" | "zeroPrice";
export interface SimError { field: keyof SimInput | "allocation" | "liquidity"; code: SimErrorCode; params?: Record<string, number> }

export const DEFAULT_INPUT: SimInput = {
  name: "Example Token", symbol: "EXMPL", totalSupply: 1_000_000_000, initialPriceSol: 0.0000001,
  liquiditySol: 30, liquidityTokens: 300_000_000, creatorPct: 10, communityPct: 70, marketingPct: 10, teamPct: 10,
  vestingMonths: 12, buyVolumeSol: 50, sellVolumeSol: 30, buyers: 100, feeBps: 25, solUsd: 150,
};

export type ScenarioId = "conservative" | "balanced" | "aggressive";
/** Each scenario scales the entered buy and sell volume (market assumptions, not forecasts). */
export const SCENARIOS: Record<ScenarioId, { buy: number; sell: number }> = {
  conservative: { buy: 0.5, sell: 1.5 },
  balanced: { buy: 1, sell: 1 },
  aggressive: { buy: 2, sell: 0.5 },
};

export function validate(raw: unknown): { ok: true; input: SimInput } | { ok: false; errors: SimError[] } {
  const p = simInputSchema.safeParse(raw);
  if (!p.success) {
    return { ok: false, errors: p.error.issues.map((i) => ({ field: String(i.path[0]) as keyof SimInput, code: (i.message as SimErrorCode) ?? "number" })) };
  }
  const v = p.data;
  const errors: SimError[] = [];
  const sum = v.creatorPct + v.communityPct + v.marketingPct + v.teamPct;
  if (Math.abs(sum - 100) > 1e-9) errors.push({ field: "allocation", code: "allocationSum", params: { sum: Math.round(sum * 100) / 100 } });
  if (v.totalSupply <= 0) errors.push({ field: "totalSupply", code: "zeroSupply" });
  if (v.initialPriceSol <= 0) errors.push({ field: "initialPriceSol", code: "zeroPrice" });
  if (v.liquiditySol <= 0 || v.liquidityTokens <= 0) errors.push({ field: "liquidity", code: "zeroLiquidity" });
  if (v.liquidityTokens > (v.totalSupply * v.communityPct) / 100 + 1e-6) errors.push({ field: "liquidityTokens", code: "liquidityExceedsCommunity" });
  if (v.liquiditySol > 0 && v.liquidityTokens > 0 && v.initialPriceSol > 0) {
    const poolPrice = v.liquiditySol / v.liquidityTokens;
    if (Math.abs(poolPrice / v.initialPriceSol - 1) > PRICE_TOLERANCE) errors.push({ field: "liquidity", code: "priceMismatch", params: { poolPrice } });
  }
  return errors.length ? { ok: false, errors } : { ok: true, input: v };
}

// ---- constant-product math (fee on input) ----
export interface Pool { sol: number; tokens: number }
export const spot = (p: Pool) => p.sol / p.tokens;
/** Buy with `solIn`: returns tokens out and the new pool. */
export function buy(p: Pool, solIn: number, feeBps: number) {
  const eff = solIn * (1 - feeBps / 10_000);
  const out = (p.tokens * eff) / (p.sol + eff);
  return { out, pool: { sol: p.sol + solIn, tokens: p.tokens - out } };
}
/** Sell `tokensIn`: returns SOL out and the new pool. */
export function sell(p: Pool, tokensIn: number, feeBps: number) {
  const eff = tokensIn * (1 - feeBps / 10_000);
  const out = (p.sol * eff) / (p.tokens + eff);
  return { out, pool: { sol: p.sol - out, tokens: p.tokens + tokensIn } };
}

export interface ImpactRow { side: "buy" | "sell"; amount: number; amountSol: number; out: number; priceImpactPct: number; slippagePct: number }
/**
 * priceImpactPct: how far the pool's spot price moves (up for a buy, down for a sell).
 * slippagePct: how much worse the average execution price is than the spot before the trade, fee included.
 */
export function impactRow(p: Pool, side: "buy" | "sell", amount: number, feeBps: number): ImpactRow {
  const s0 = spot(p);
  if (side === "buy") {
    const r = buy(p, amount, feeBps);
    const exec = r.out > 0 ? amount / r.out : Infinity;
    return { side, amount, amountSol: amount, out: r.out, priceImpactPct: (spot(r.pool) / s0 - 1) * 100, slippagePct: (exec / s0 - 1) * 100 };
  }
  const r = sell(p, amount, feeBps);
  const exec = amount > 0 ? r.out / amount : 0;
  return { side, amount, amountSol: amount * s0, out: r.out, priceImpactPct: (1 - spot(r.pool) / s0) * 100, slippagePct: (1 - exec / s0) * 100 };
}

/** Tokens that must be sold into the pool to remove `drainPct` % of its SOL. */
export function tokensToDrain(p: Pool, drainPct: number, feeBps: number) {
  const x1 = p.sol * (1 - drainPct / 100);
  const y1 = (p.sol * p.tokens) / x1;
  return (y1 - p.tokens) / (1 - feeBps / 10_000);
}

export interface ScenarioResult {
  id: ScenarioId; buySol: number; sellSol: number;
  path: { step: number; priceSol: number }[];
  finalPriceSol: number; changePct: number; maxDrawdownPct: number; poolSolEnd: number; marketCapEndSol: number;
}

const MAX_STEPS = 200;
/**
 * Hypothetical flow: the buy volume is split evenly across `buyers`, the sell volume (in SOL at the time of each sale)
 * across the same number of sales, and trades alternate buy, sell, buy... Longer runs are grouped into at most
 * MAX_STEPS rounds so the cost stays bounded for any input.
 */
export function runScenario(input: SimInput, id: ScenarioId, circulating: number): ScenarioResult {
  const sc = SCENARIOS[id];
  const buySol = input.buyVolumeSol * sc.buy, sellSol = input.sellVolumeSol * sc.sell;
  const rounds = Math.min(input.buyers, MAX_STEPS);
  let pool: Pool = { sol: input.liquiditySol, tokens: input.liquidityTokens };
  const start = spot(pool);
  const path = [{ step: 0, priceSol: start }];
  let peak = start, dd = 0;
  for (let r = 1; r <= rounds; r++) {
    pool = buy(pool, buySol / rounds, input.feeBps).pool;
    const chunk = sellSol / rounds;
    if (chunk > 0) {
      // Sell tokens worth `chunk` SOL at the current spot, but never more SOL than the pool can give.
      const tokens = Math.min(chunk / spot(pool), tokensToDrain(pool, 99, input.feeBps));
      pool = sell(pool, tokens, input.feeBps).pool;
    }
    const s = spot(pool);
    peak = Math.max(peak, s);
    dd = Math.max(dd, (1 - s / peak) * 100);
    path.push({ step: r, priceSol: s });
  }
  const final = spot(pool);
  return { id, buySol, sellSol, path, finalPriceSol: final, changePct: (final / start - 1) * 100, maxDrawdownPct: dd, poolSolEnd: pool.sol, marketCapEndSol: final * circulating };
}

export interface VestingRow { month: number; creator: number; team: number; marketing: number; community: number; circulating: number; circulatingPct: number }
/** Creator and team vest linearly each month over `vestingMonths` (all at launch when 0); marketing and community are unlocked at launch. */
export function vestingSchedule(input: SimInput): VestingRow[] {
  const S = input.totalSupply;
  const creator = (S * input.creatorPct) / 100, team = (S * input.teamPct) / 100;
  const marketing = (S * input.marketingPct) / 100, community = (S * input.communityPct) / 100;
  const months = input.vestingMonths;
  const step = Math.max(1, Math.ceil(months / 60)); // at most ~60 rows
  const ms: number[] = [];
  for (let m = 0; m < months; m += step) ms.push(m);
  ms.push(months);
  const rows: VestingRow[] = ms.map((m) => {
    const f = months === 0 ? 1 : m / months;
    const c = creator * f, t = team * f;
    const circ = c + t + marketing + community;
    return { month: m, creator: c, team: t, marketing, community, circulating: circ, circulatingPct: (circ / S) * 100 };
  });
  return rows;
}

export type WarningCode = "thinLiquidity" | "smallPool" | "highConcentration" | "shortVesting" | "insiderDrain" | "highImpact" | "sellPressure";
export interface SimResult {
  input: SimInput;
  priceSol: number; circulatingAtLaunch: number;
  marketCapSol: number; fdvSol: number; marketCapUsd: number; fdvUsd: number; poolValueSol: number; liquidityRatioPct: number;
  allocation: { key: "creator" | "community" | "marketing" | "team"; pct: number; tokens: number }[];
  liquidityShareOfSupplyPct: number;
  insiderPct: number;
  impact: ImpactRow[];
  depletion: { drainPct: number; tokens: number; supplyPct: number; insidersCan: boolean }[];
  scenarios: ScenarioResult[];
  vesting: VestingRow[];
  warnings: { code: WarningCode; value: number }[];
}

export const BUY_SIZES = [0.1, 0.5, 1, 5, 10, 25];
export const SELL_SUPPLY_PCT = [0.1, 0.5, 1, 2, 5];

export function simulate(input: SimInput): SimResult {
  const S = input.totalSupply;
  const pool: Pool = { sol: input.liquiditySol, tokens: input.liquidityTokens };
  const priceSol = spot(pool);
  const vesting = vestingSchedule(input);
  const circulatingAtLaunch = vesting[0].circulating;
  const marketCapSol = priceSol * circulatingAtLaunch, fdvSol = priceSol * S;
  const poolValueSol = input.liquiditySol * 2;
  const insiderPct = input.creatorPct + input.teamPct;
  const insiderTokens = (S * insiderPct) / 100;

  const impact = [
    ...BUY_SIZES.map((a) => impactRow(pool, "buy", a, input.feeBps)),
    ...SELL_SUPPLY_PCT.map((p) => impactRow(pool, "sell", (S * p) / 100, input.feeBps)),
  ];
  const depletion = [25, 50, 75, 90].map((d) => {
    const tokens = tokensToDrain(pool, d, input.feeBps);
    return { drainPct: d, tokens, supplyPct: (tokens / S) * 100, insidersCan: insiderTokens >= tokens };
  });
  const scenarios = (Object.keys(SCENARIOS) as ScenarioId[]).map((id) => runScenario(input, id, circulatingAtLaunch));

  const warnings: SimResult["warnings"] = [];
  const liquidityRatioPct = marketCapSol > 0 ? (poolValueSol / marketCapSol) * 100 : 0;
  if (liquidityRatioPct < 10) warnings.push({ code: "thinLiquidity", value: liquidityRatioPct });
  if (input.liquiditySol < 10) warnings.push({ code: "smallPool", value: input.liquiditySol });
  if (insiderPct > 30) warnings.push({ code: "highConcentration", value: insiderPct });
  if (insiderPct > 10 && input.vestingMonths < 6) warnings.push({ code: "shortVesting", value: input.vestingMonths });
  const drain50 = depletion.find((d) => d.drainPct === 50)!;
  if (drain50.insidersCan) warnings.push({ code: "insiderDrain", value: drain50.supplyPct });
  const oneSol = impact.find((r) => r.side === "buy" && r.amount === 1)!;
  if (oneSol.priceImpactPct > 10) warnings.push({ code: "highImpact", value: oneSol.priceImpactPct });
  const conservative = scenarios.find((s) => s.id === "conservative")!;
  if (conservative.changePct < -50) warnings.push({ code: "sellPressure", value: conservative.changePct });

  return {
    input, priceSol, circulatingAtLaunch, marketCapSol, fdvSol, marketCapUsd: marketCapSol * input.solUsd, fdvUsd: fdvSol * input.solUsd,
    poolValueSol, liquidityRatioPct,
    allocation: (["creator", "community", "marketing", "team"] as const).map((k) => ({ key: k, pct: input[`${k}Pct`], tokens: (S * input[`${k}Pct`]) / 100 })),
    liquidityShareOfSupplyPct: (input.liquidityTokens / S) * 100,
    insiderPct, impact, depletion, scenarios, vesting, warnings,
  };
}

/** Validate then simulate; the one entry point for the page and the API. */
export function run(raw: unknown): { ok: true; result: SimResult } | { ok: false; errors: SimError[] } {
  const v = validate(raw);
  return v.ok ? { ok: true, result: simulate(v.input) } : v;
}

/** Flat CSV of the main figures, for the exportable report. Every cell is a number or a fixed label. */
export function toCsv(r: SimResult): string {
  const rows: (string | number)[][] = [
    ["section", "metric", "value"],
    ["summary", "price_sol", r.priceSol], ["summary", "market_cap_sol", r.marketCapSol], ["summary", "fdv_sol", r.fdvSol],
    ["summary", "market_cap_usd", r.marketCapUsd], ["summary", "fdv_usd", r.fdvUsd], ["summary", "liquidity_ratio_pct", r.liquidityRatioPct],
    ["summary", "insider_pct", r.insiderPct],
    ...r.allocation.map((a) => ["allocation", `${a.key}_pct`, a.pct]),
    ...r.impact.map((i) => ["impact", `${i.side}_${i.amount}`, i.priceImpactPct]),
    ...r.depletion.map((d) => ["depletion", `drain_${d.drainPct}_supply_pct`, d.supplyPct]),
    ...r.scenarios.flatMap((s) => [["scenario", `${s.id}_change_pct`, s.changePct], ["scenario", `${s.id}_max_drawdown_pct`, s.maxDrawdownPct]]),
    ...r.vesting.map((v) => ["vesting", `month_${v.month}_circulating_pct`, v.circulatingPct]),
  ];
  return rows.map((row) => row.map((c) => (typeof c === "number" ? String(Number(c.toPrecision(10))) : c)).join(",")).join("\n");
}
