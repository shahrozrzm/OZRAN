/**
 * Bonding-curve mode of the Launch Simulator. SIMULATION ONLY: nothing here touches a chain, a wallet or funds.
 *
 * It runs the exact integer math of the ozran-launchpad program (quoteBuy / quoteSell / deriveCurve from
 * src/lib/launchpad/curve.ts, which mirror programs/ozran-launchpad/src/curve_math.rs) on a hypothetical order flow.
 * The curve parameters are therefore what the program would accept, and each simulated trade gets the amount the
 * program would give for that exact state. The order flow itself is an assumption: real buyers, bots, timing, the
 * launch-protection rules and anything after migration are not modelled. Results are estimates, not forecasts.
 *
 * Pure and isomorphic: the page runs it on every input change, the API validates and runs the same code.
 */
import { z } from "zod";
import {
  BPS, MAX_FEE_BPS, deriveCurve, poolTokens, quoteBuy, quoteSell, spotPrice, tokensForSol, validateCurveArgs,
  type CreateCurveArgs, type CurveArgsError, type Reserves,
} from "@/lib/launchpad/curve";
import { SCENARIOS, type ScenarioId } from "./launch";

export const CURVE_DECIMALS = 6;
const LAMPORTS = 1e9;
const UNIT = 10n ** BigInt(CURVE_DECIMALS);

const num = (max: number) => z.number({ error: "number" }).refine(Number.isFinite, "number").min(0, "negative").max(max, "tooLarge");
const int = (max: number) => z.number({ error: "number" }).int("integer").min(0, "negative").max(max, "tooLarge");

export const curveSimSchema = z.object({
  totalSupply: num(1e12),
  curvePct: num(100),
  graduationSol: num(100_000),
  virtualSol: num(1_000_000),
  sellThroughPct: num(100),
  reserveSol: num(100_000),
  platformFeeBps: int(MAX_FEE_BPS),
  creatorFeeBps: int(MAX_FEE_BPS),
  buyVolumeSol: num(10_000_000),
  sellVolumeSol: num(10_000_000),
  trades: z.number({ error: "number" }).int("integer").min(1, "atLeastOne").max(10_000, "tooLarge"),
  solUsd: num(1e6),
});
export type CurveSimInput = z.infer<typeof curveSimSchema>;

export const DEFAULT_CURVE_INPUT: CurveSimInput = {
  totalSupply: 1_000_000_000, curvePct: 50, graduationSol: 5, virtualSol: 30, sellThroughPct: 80, reserveSol: 0.2,
  platformFeeBps: 100, creatorFeeBps: 0, buyVolumeSol: 10, sellVolumeSol: 3, trades: 50, solUsd: 150,
};

export type CurveSimErrorCode = "number" | "negative" | "tooLarge" | "integer" | "atLeastOne" | "depositAboveSupply" | CurveArgsError;
export interface CurveSimError { field: keyof CurveSimInput | "curve"; code: CurveSimErrorCode }

const lamports = (sol: number) => BigInt(Math.round(sol * LAMPORTS));
const toSol = (l: bigint) => Number(l) / LAMPORTS;
const toTokens = (base: bigint) => Number(base) / Number(UNIT);

/** The arguments a creator would sign for these inputs (start time and protection are irrelevant to the math). */
export function curveArgs(v: CurveSimInput): { args: CreateCurveArgs; soldAtGraduation: bigint } | { error: CurveArgsError | "depositAboveSupply" } {
  const supply = BigInt(Math.round(v.totalSupply)) * UNIT;
  const curveSupply = (supply * BigInt(Math.round(v.curvePct * 100))) / BPS;
  const virtualSol = lamports(v.virtualSol), graduationSol = lamports(v.graduationSol), migrationReserve = lamports(v.reserveSol);
  const sellThroughBps = Math.round(v.sellThroughPct * 100);
  if (curveSupply === 0n || virtualSol === 0n || graduationSol === 0n || sellThroughBps === 0) return { error: "zero" };
  try {
    const d = deriveCurve({ curveSupply, virtualSol, graduationSol, migrationReserve, sellThroughBps });
    const args: CreateCurveArgs = {
      virtualSol, virtualToken: d.virtualToken, curveSupply, migrationTokens: d.migrationTokens, graduationSol, migrationReserve,
      platformFeeBps: v.platformFeeBps, creatorFeeBps: v.creatorFeeBps, maxBuySol: 0n, maxSellTokens: 0n, maxWalletTokens: 0n,
      startTs: 0, protectionSeconds: 0, protectionMaxBuySol: 0n, protectionNoSell: false, protectionOneBuyPerSlot: false, lpMode: "burn", lpLockSeconds: 0,
    };
    const err = validateCurveArgs(args, 0);
    if (err) return { error: err };
    if (curveSupply + d.migrationTokens > supply) return { error: "depositAboveSupply" };
    return { args, soldAtGraduation: d.soldAtGraduation };
  } catch { return { error: "math" }; }
}

export function validateCurve(raw: unknown): { ok: true; input: CurveSimInput; args: CreateCurveArgs; soldAtGraduation: bigint } | { ok: false; errors: CurveSimError[] } {
  const p = curveSimSchema.safeParse(raw);
  if (!p.success) return { ok: false, errors: p.error.issues.map((i) => ({ field: String(i.path[0]) as keyof CurveSimInput, code: i.message as CurveSimErrorCode })) };
  const c = curveArgs(p.data);
  if ("error" in c) return { ok: false, errors: [{ field: "curve", code: c.error }] };
  return { ok: true, input: p.data, args: c.args, soldAtGraduation: c.soldAtGraduation };
}

const start = (a: CreateCurveArgs): Reserves => ({ vs: a.virtualSol, vt: a.virtualToken, realSol: 0n, realToken: a.curveSupply });
const price = (r: Reserves) => spotPrice(r.vs, r.vt, CURVE_DECIMALS);

export interface CurveImpactRow { solIn: number; tokensOut: number; supplyPct: number; priceImpactPct: number; avgPremiumPct: number; capped: boolean }
export const CURVE_BUY_SIZES = [0.1, 0.5, 1, 2, 5];

/** A single buy of `sol` (fees included) as the very first trade on the curve. */
export function firstBuy(a: CreateCurveArgs, sol: number, supply: number): CurveImpactRow | null {
  const r = start(a);
  try {
    const q = quoteBuy(r, lamports(sol), a.platformFeeBps, a.creatorFeeBps, a.graduationSol);
    const p0 = price(r), out = toTokens(q.tokensOut);
    const avg = toSol(q.solIn) / out;
    return { solIn: sol, tokensOut: out, supplyPct: (out / supply) * 100, priceImpactPct: (price(q.after) / p0 - 1) * 100, avgPremiumPct: (avg / p0 - 1) * 100, capped: q.capped };
  } catch { return null; }
}

export interface CurveScenario {
  id: ScenarioId; buySol: number; sellSol: number;
  path: { step: number; priceSol: number; progressPct: number }[];
  graduated: boolean; graduatedAtStep: number | null; progressPct: number;
  finalPriceSol: number; changePct: number; maxDrawdownPct: number;
  /** SOL actually spent by buyers (fees included) and received by sellers (after fees). */
  spentSol: number; receivedSol: number; platformFeesSol: number; creatorFeesSol: number;
  tokensSoldPct: number; curveSolEnd: number;
}

const MAX_STEPS = 200;
/**
 * Hypothetical flow: the scenario's buy volume (fees included) is split evenly across `trades` buys and the sell
 * volume across as many sells (each sized in SOL at the price of the moment, never more tokens than buyers hold);
 * trades alternate buy, sell. The curve stops trading the moment it reaches the graduation threshold, as on chain.
 */
export function runCurveScenario(input: CurveSimInput, a: CreateCurveArgs, id: ScenarioId): CurveScenario {
  const sc = SCENARIOS[id];
  const buySol = input.buyVolumeSol * sc.buy, sellSol = input.sellVolumeSol * sc.sell;
  const steps = Math.min(input.trades, MAX_STEPS);
  let r = start(a);
  const p0 = price(r);
  const progress = () => Number((r.realSol * 10_000n) / a.graduationSol) / 100;
  const path = [{ step: 0, priceSol: p0, progressPct: 0 }];
  let held = 0n, spent = 0n, received = 0n, pf = 0n, cf = 0n, peak = p0, dd = 0, graduatedAt: number | null = null;
  const buyChunk = lamports(buySol / steps), sellChunk = lamports(sellSol / steps);
  for (let s = 1; s <= steps && graduatedAt == null; s++) {
    if (buyChunk > 0n) {
      try {
        const q = quoteBuy(r, buyChunk, a.platformFeeBps, a.creatorFeeBps, a.graduationSol - r.realSol);
        r = q.after; held += q.tokensOut; spent += q.totalCost; pf += q.platformFee; cf += q.creatorFee;
      } catch { /* too small to buy anything: the flow continues */ }
      peak = Math.max(peak, price(r));
    }
    if (r.realSol >= a.graduationSol) graduatedAt = s;
    else if (sellChunk > 0n && held > 0n && sellChunk < r.vs) {
      // Tokens whose gross proceeds are `sellChunk` at this state: solForSell(vs, vt, t) = g  ⇔  t = g·vt / (vs − g).
      let t = (sellChunk * r.vt) / (r.vs - sellChunk);
      if (t > held) t = held;
      try {
        const q = quoteSell(r, t, a.platformFeeBps, a.creatorFeeBps);
        r = q.after; held -= t; received += q.solOutNet; pf += q.platformFee; cf += q.creatorFee;
      } catch { /* the curve cannot pay this sale: skipped */ }
    }
    const p = price(r);
    peak = Math.max(peak, p);
    dd = Math.max(dd, (1 - p / peak) * 100);
    path.push({ step: s, priceSol: p, progressPct: progress() });
  }
  const final = price(r);
  return {
    id, buySol, sellSol, path, graduated: graduatedAt != null, graduatedAtStep: graduatedAt, progressPct: progress(),
    finalPriceSol: final, changePct: (final / p0 - 1) * 100, maxDrawdownPct: dd,
    spentSol: toSol(spent), receivedSol: toSol(received), platformFeesSol: toSol(pf), creatorFeesSol: toSol(cf),
    tokensSoldPct: Number(((a.curveSupply - r.realToken) * 10_000n) / a.curveSupply) / 100, curveSolEnd: toSol(r.realSol),
  };
}

export type CurveWarningCode = "creatorKeepsMuch" | "firstBuyLarge" | "steepCurve" | "noGraduation" | "lowPoolSol";
export interface CurveSimResult {
  input: CurveSimInput;
  plan: {
    startPriceSol: number; graduationPriceSol: number; poolPriceSol: number; priceMultiple: number;
    curveTokensPct: number; soldAtGraduationPct: number; burnedAtMigrationPct: number; migrationTokensPct: number; poolTokensPct: number;
    depositPct: number; creatorKeepsPct: number; poolSol: number; costToGraduateSol: number;
    startFdvUsd: number; graduationFdvUsd: number;
  };
  /** Price along the curve as SOL is raised (0 → graduation), from the program's own formula. */
  curve: { raisedSol: number; priceSol: number }[];
  impact: CurveImpactRow[];
  scenarios: CurveScenario[];
  warnings: { code: CurveWarningCode; value: number }[];
}

export function simulateCurve(input: CurveSimInput, a: CreateCurveArgs, soldAtGraduation: bigint): CurveSimResult {
  const supply = BigInt(Math.round(input.totalSupply)) * UNIT;
  const pct = (x: bigint) => Number((x * 1_000_000n) / supply) / 10_000;
  const startPrice = spotPrice(a.virtualSol, a.virtualToken, CURVE_DECIMALS);
  const gradVs = a.virtualSol + a.graduationSol, gradVt = a.virtualToken - soldAtGraduation;
  const gradPrice = spotPrice(gradVs, gradVt, CURVE_DECIMALS);
  const inPool = poolTokens(gradVs, gradVt, a.graduationSol, a.migrationReserve);
  const poolSol = toSol(a.graduationSol - a.migrationReserve);
  const deposit = a.curveSupply + a.migrationTokens;
  const plan = {
    startPriceSol: startPrice, graduationPriceSol: gradPrice, poolPriceSol: poolSol / toTokens(inPool), priceMultiple: gradPrice / startPrice,
    curveTokensPct: pct(a.curveSupply), soldAtGraduationPct: pct(soldAtGraduation), // As in migrate: unsold curve tokens and migration tokens the pool does not need are burned.
    burnedAtMigrationPct: pct(a.curveSupply - soldAtGraduation + a.migrationTokens - inPool),
    migrationTokensPct: pct(a.migrationTokens), poolTokensPct: pct(inPool), depositPct: pct(deposit), creatorKeepsPct: pct(supply - deposit),
    poolSol, costToGraduateSol: toSol(a.graduationSol + (a.graduationSol * BigInt(a.platformFeeBps + a.creatorFeeBps)) / BPS),
    startFdvUsd: startPrice * input.totalSupply * input.solUsd, graduationFdvUsd: gradPrice * input.totalSupply * input.solUsd,
  };
  const curve = Array.from({ length: 21 }, (_, i) => {
    const raised = (a.graduationSol * BigInt(i)) / 20n;
    const sold = tokensForSol(a.virtualSol, a.virtualToken, raised);
    return { raisedSol: toSol(raised), priceSol: spotPrice(a.virtualSol + raised, a.virtualToken - sold, CURVE_DECIMALS) };
  });
  const impact = CURVE_BUY_SIZES.map((s) => firstBuy(a, s, input.totalSupply)).filter((x): x is CurveImpactRow => x != null);
  const scenarios = (["conservative", "balanced", "aggressive"] as ScenarioId[]).map((id) => runCurveScenario(input, a, id));

  const warnings: CurveSimResult["warnings"] = [];
  if (plan.creatorKeepsPct > 20) warnings.push({ code: "creatorKeepsMuch", value: plan.creatorKeepsPct });
  const oneSol = impact.find((i) => i.solIn === 1);
  if (oneSol && oneSol.supplyPct > 3) warnings.push({ code: "firstBuyLarge", value: oneSol.supplyPct });
  if (plan.priceMultiple > 10) warnings.push({ code: "steepCurve", value: plan.priceMultiple });
  const balanced = scenarios.find((s) => s.id === "balanced")!;
  if (!balanced.graduated) warnings.push({ code: "noGraduation", value: balanced.progressPct });
  if (plan.poolSol < 2) warnings.push({ code: "lowPoolSol", value: plan.poolSol });
  return { input, plan, curve, impact, scenarios, warnings };
}

export function runCurve(raw: unknown): { ok: true; result: CurveSimResult } | { ok: false; errors: CurveSimError[] } {
  const v = validateCurve(raw);
  if (!v.ok) return v;
  return { ok: true, result: simulateCurve(v.input, v.args, v.soldAtGraduation) };
}

/** Flat CSV of the main figures. Every cell is a number or a fixed label. */
export function curveToCsv(r: CurveSimResult): string {
  const rows: (string | number)[][] = [["section", "metric", "conservative", "balanced", "aggressive"]];
  for (const [k, v] of Object.entries(r.input)) rows.push(["input", k, v, "", ""]);
  for (const [k, v] of Object.entries(r.plan)) rows.push(["plan", k, v, "", ""]);
  const keys: (keyof CurveScenario)[] = ["buySol", "sellSol", "graduated", "graduatedAtStep", "progressPct", "finalPriceSol", "changePct", "maxDrawdownPct", "spentSol", "receivedSol", "platformFeesSol", "creatorFeesSol", "tokensSoldPct", "curveSolEnd"];
  for (const k of keys) rows.push(["scenario", k, ...r.scenarios.map((s) => { const v = s[k]; return v == null ? "" : typeof v === "boolean" ? (v ? 1 : 0) : (v as number); })]);
  for (const i of r.impact) rows.push(["firstBuy", `${i.solIn} SOL`, i.tokensOut, i.supplyPct, i.priceImpactPct]);
  return rows.map((row) => row.join(",")).join("\n");
}
