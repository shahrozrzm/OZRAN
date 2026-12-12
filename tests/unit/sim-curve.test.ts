import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import en from "@/messages/en.json";
import { quoteBuy } from "@/lib/launchpad/curve";
import { CURVE_DECIMALS, DEFAULT_CURVE_INPUT, curveArgs, curveToCsv, runCurve, validateCurve, type CurveSimInput } from "@/lib/sim/curve";

const ok = (over: Partial<CurveSimInput> = {}) => {
  const r = runCurve({ ...DEFAULT_CURVE_INPUT, ...over });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.result;
};
const codes = (over: Record<string, unknown>) => {
  const r = validateCurve({ ...DEFAULT_CURVE_INPUT, ...over });
  return r.ok ? [] : r.errors.map((e) => e.code);
};

describe("bonding-curve simulator: plan", () => {
  it("the defaults are a curve the program would accept", () => {
    const c = curveArgs(DEFAULT_CURVE_INPUT);
    expect("args" in c).toBe(true);
  });

  it("the pool opens at the curve's graduation price and the supply split adds up", () => {
    const { plan } = ok();
    expect(Math.abs(plan.poolPriceSol / plan.graduationPriceSol - 1)).toBeLessThan(0.001);
    expect(plan.priceMultiple).toBeGreaterThan(1);
    expect(plan.depositPct).toBeCloseTo(plan.curveTokensPct + plan.migrationTokensPct, 3);
    expect(plan.depositPct + plan.creatorKeepsPct).toBeCloseTo(100, 2);
    // Every token deposited ends up sold, in the pool or burned; the rest stays with the creator.
    expect(plan.soldAtGraduationPct + plan.poolTokensPct + plan.burnedAtMigrationPct).toBeCloseTo(plan.depositPct, 3);
    expect(plan.soldAtGraduationPct).toBeCloseTo(plan.curveTokensPct * DEFAULT_CURVE_INPUT.sellThroughPct / 100, 2);
    expect(plan.poolSol).toBeCloseTo(DEFAULT_CURVE_INPUT.graduationSol - DEFAULT_CURVE_INPUT.reserveSol, 9);
    expect(plan.costToGraduateSol).toBeCloseTo(5 * 1.01, 9);
  });

  it("the price along the curve only rises, from the start price to the graduation price", () => {
    const r = ok();
    for (let i = 1; i < r.curve.length; i++) expect(r.curve[i].priceSol).toBeGreaterThan(r.curve[i - 1].priceSol);
    expect(r.curve[0].priceSol).toBe(r.plan.startPriceSol);
    expect(Math.abs(r.curve.at(-1)!.priceSol / r.plan.graduationPriceSol - 1)).toBeLessThan(1e-6);
  });

  it("first-buy figures are exactly the program's quote", () => {
    const c = curveArgs(DEFAULT_CURVE_INPUT);
    if (!("args" in c)) throw new Error("bad");
    const a = c.args;
    const q = quoteBuy({ vs: a.virtualSol, vt: a.virtualToken, realSol: 0n, realToken: a.curveSupply }, 1_000_000_000n, a.platformFeeBps, a.creatorFeeBps, a.graduationSol);
    const row = ok().impact.find((i) => i.solIn === 1)!;
    expect(row.tokensOut).toBe(Number(q.tokensOut) / 10 ** CURVE_DECIMALS);
    // Bigger buys move the price more.
    const impacts = ok().impact.map((i) => i.priceImpactPct);
    for (let i = 1; i < impacts.length; i++) expect(impacts[i]).toBeGreaterThan(impacts[i - 1]);
  });
});

describe("bonding-curve simulator: scenarios", () => {
  it("runs the three labelled scenarios and every figure is finite", () => {
    const r = ok();
    expect(r.scenarios.map((s) => s.id)).toEqual(["conservative", "balanced", "aggressive"]);
    for (const s of r.scenarios) for (const [k, v] of Object.entries(s)) if (typeof v === "number") expect(Number.isFinite(v), k).toBe(true);
  });

  it("never raises more than the threshold; a graduated curve stops at exactly the threshold", () => {
    for (const buyVolumeSol of [1, 10, 100, 10_000]) {
      for (const s of ok({ buyVolumeSol }).scenarios) {
        expect(s.curveSolEnd).toBeLessThanOrEqual(DEFAULT_CURVE_INPUT.graduationSol + 1e-9);
        expect(s.progressPct).toBeLessThanOrEqual(100);
        if (s.graduated) { expect(s.progressPct).toBe(100); expect(s.curveSolEnd).toBeCloseTo(DEFAULT_CURVE_INPUT.graduationSol, 9); expect(s.path.length - 1).toBe(s.graduatedAtStep); }
      }
    }
  });

  it("aggressive flow graduates no later than balanced; with enough volume all graduate", () => {
    const r = ok({ buyVolumeSol: 20, sellVolumeSol: 1 });
    const [, bal, agg] = r.scenarios;
    expect(agg.graduated).toBe(true);
    if (bal.graduated) expect(agg.graduatedAtStep!).toBeLessThanOrEqual(bal.graduatedAtStep!);
    expect(ok({ buyVolumeSol: 1_000 }).scenarios.every((s) => s.graduated)).toBe(true);
  });

  it("fees are the configured share of the traded SOL, and none without fees", () => {
    const s = ok({ sellVolumeSol: 0 }).scenarios[1];
    expect(s.platformFeesSol / (s.spentSol - s.platformFeesSol)).toBeCloseTo(0.01, 4);
    const free = ok({ platformFeeBps: 0, creatorFeeBps: 0 }).scenarios[1];
    expect(free.platformFeesSol + free.creatorFeesSol).toBe(0);
  });

  it("sells never exceed what the simulated buyers hold", () => {
    for (const s of ok({ buyVolumeSol: 2, sellVolumeSol: 50 }).scenarios) {
      expect(s.receivedSol).toBeLessThanOrEqual(s.spentSol);
      expect(s.tokensSoldPct).toBeGreaterThanOrEqual(0);
    }
  });

  it("warnings are raised from the figures, not added by default", () => {
    expect(ok({ curvePct: 30 }).warnings.map((w) => w.code)).toContain("creatorKeepsMuch");
    expect(ok({ buyVolumeSol: 1 }).warnings.map((w) => w.code)).toContain("noGraduation");
    expect(ok({ buyVolumeSol: 1_000 }).warnings.map((w) => w.code)).not.toContain("noGraduation");
    expect(ok({ virtualSol: 1, graduationSol: 5, sellThroughPct: 90 }).warnings.map((w) => w.code)).toContain("steepCurve");
    expect(ok({ graduationSol: 1.5 }).warnings.map((w) => w.code)).toContain("lowPoolSol");
  });
});

describe("bonding-curve simulator: validation", () => {
  it("rejects what the program or the form would reject", () => {
    expect(codes({ reserveSol: 0.1 })).toEqual(["reserveTooSmall"]);
    expect(codes({ graduationSol: 0.25 })).toEqual(["graduationTooSmall"]);
    expect(codes({ platformFeeBps: 101 })).toEqual(["tooLarge"]);
    expect(codes({ creatorFeeBps: 1.5 })).toEqual(["integer"]);
    expect(codes({ curvePct: 0 })).toEqual(["zero"]);
    expect(codes({ curvePct: 60, sellThroughPct: 90 })).toEqual(["depositAboveSupply"]);
    expect(codes({ trades: 0 })).toEqual(["atLeastOne"]);
    expect(codes({ buyVolumeSol: Number.NaN })).toEqual(["number"]);
    expect(codes({ solUsd: -1 })).toEqual(["negative"]);
  });

  it("every error and warning code has an English text", () => {
    const c = (en.launchSim as unknown as { curve: { error: Record<string, string>; warning: Record<string, string> } }).curve;
    for (const k of ["number", "negative", "tooLarge", "integer", "atLeastOne", "depositAboveSupply", "feeTooHigh", "zero", "supplyAboveVirtual", "reserveTooSmall", "graduationTooSmall", "thresholdBeyondSupply", "migrationTokensTooFew", "math"]) expect(c.error[k], k).toBeTruthy();
    for (const k of ["creatorKeepsMuch", "firstBuyLarge", "steepCurve", "noGraduation", "lowPoolSol"]) expect(c.warning[k], k).toBeTruthy();
  });

  it("the CSV has only numbers and fixed labels", () => {
    const csv = curveToCsv(ok());
    expect(csv).not.toMatch(/NaN|undefined|Infinity/);
    expect(csv.split("\n")[0]).toBe("section,metric,conservative,balanced,aggressive");
  });
});

describe("POST /api/simulator (curve mode)", async () => {
  const { POST } = await import("@/app/api/simulator/route");
  const post = (body: unknown) => POST(new NextRequest("https://ozran.example/api/simulator", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": "7.7.7.7" } }), undefined as never);

  it("runs the curve engine on the server", async () => {
    const r = await post({ mode: "curve", ...DEFAULT_CURVE_INPUT });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect((body.data ?? body).scenarios).toHaveLength(3);
  });

  it("rejects an invalid curve with 400 and the error codes", async () => {
    const r = await post({ mode: "curve", ...DEFAULT_CURVE_INPUT, reserveSol: 0.01 });
    expect(r.status).toBe(400);
    expect(JSON.stringify(await r.json())).toContain("reserveTooSmall");
  });
});
