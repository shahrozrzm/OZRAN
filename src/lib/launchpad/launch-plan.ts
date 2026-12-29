/**
 * Launch builder: the form a creator fills in, the templates that pre-fill it, and the plan derived from it with the
 * program's own maths (`deriveCurve`, `validateCurveArgs`, `spotPrice`). Pure functions, shared by the wizard and tests.
 *
 * Templates only fill form fields. Every value stays visible on the review step and editable in Advanced mode;
 * applying a template never changes a field the creator cannot see.
 */
import { deriveCurve, spotPrice, validateCurveArgs, type CreateCurveArgs, type CurveArgsError } from "./curve";
import { toBaseUnits } from "@/lib/utils";

export type LaunchForm = {
  curvePct: string; graduationSol: string; virtualSol: string; sellThrough: string; reserve: string; creatorFeePct: string;
  startDelayMin: string; protectionMin: string; protectionMaxBuy: string; noSell: boolean; oneBuyPerSlot: boolean;
  maxBuy: string; maxWalletPct: string; maxSellPct: string; lpMode: "burn" | "lock"; lockDays: string;
};

export const TEMPLATE_IDS = ["beginner", "community", "fair", "advanced", "vesting", "custom"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

const BASE: LaunchForm = {
  curvePct: "50", graduationSol: "5", virtualSol: "30", sellThrough: "80", reserve: "0.2", creatorFeePct: "0",
  startDelayMin: "0", protectionMin: "5", protectionMaxBuy: "0.5", noSell: false, oneBuyPerSlot: true,
  maxBuy: "0", maxWalletPct: "0", maxSellPct: "0", lpMode: "burn", lockDays: "30",
};

/**
 * Migration needs roughly two thirds of the curve amount again (measured: 50 % on the curve deposits about 83 % of the
 * balance), so no template puts more than 60 % of the balance on the curve.
 * Every template stays inside the program's limits; `tests/unit/launch-plan.test.ts` checks each one. */
export const TEMPLATES: Record<TemplateId, LaunchForm> = {
  beginner: BASE,
  community: { ...BASE, curvePct: "55", graduationSol: "10", virtualSol: "40", creatorFeePct: "0.5", protectionMin: "10", protectionMaxBuy: "0.25", maxWalletPct: "2" },
  fair: { ...BASE, curvePct: "60", graduationSol: "10", virtualSol: "40", startDelayMin: "10", protectionMin: "15", protectionMaxBuy: "0.2", maxBuy: "2", maxWalletPct: "1" },
  advanced: { ...BASE, curvePct: "55", graduationSol: "20", virtualSol: "60", sellThrough: "85", creatorFeePct: "1", protectionMaxBuy: "1", lpMode: "lock", lockDays: "180" },
  vesting: { ...BASE, curvePct: "50", graduationSol: "10", virtualSol: "40", creatorFeePct: "0.5", protectionMin: "10", protectionMaxBuy: "0.3", maxWalletPct: "2", lpMode: "lock", lockDays: "365" },
  custom: BASE,
};

/** Fields Beginner mode shows; the rest keep the template's values and are listed read-only on the review step. */
export const BEGINNER_FIELDS: (keyof LaunchForm)[] = ["curvePct", "graduationSol", "creatorFeePct", "startDelayMin", "protectionMin", "lpMode", "lockDays"];

export const WIZARD_STEPS = ["start", "token", "mechanics", "protection", "liquidity", "review"] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

const num = (s: string) => { const n = Number(s); return Number.isFinite(n) ? n : 0; };
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
export const solToLamports = (s: string) => { try { return toBaseUnits(s || "0", 9); } catch { return 0n; } };
/** A percentage of `of`, in hundredths of a percent, rounded down. */
const pctOf = (of: bigint, pct: number) => (of * BigInt(Math.round(clamp(pct, 0, 100) * 100))) / 10_000n;

export type PlanInput = { balance: bigint; supply: bigint; decimals: number; platformFeeBps: number; now: number };
export type Plan = {
  args: CreateCurveArgs; err: CurveArgsError | null; deposit: bigint; overBalance: boolean; retained: bigint;
  startPrice: number; gradPrice: number; sold: bigint; burned: bigint; poolSol: bigint;
};

/** The create_curve arguments for a form, or the reason they cannot be computed. */
export function planLaunch(f: LaunchForm, p: PlanInput): Plan | { error: "zero" | "math" } {
  const curveSupply = pctOf(p.balance, num(f.curvePct));
  const graduationSol = solToLamports(f.graduationSol), virtualSol = solToLamports(f.virtualSol), migrationReserve = solToLamports(f.reserve);
  const sellThroughBps = Math.round(clamp(num(f.sellThrough), 1, 100) * 100);
  if (curveSupply === 0n || graduationSol === 0n || virtualSol === 0n) return { error: "zero" };
  try {
    const d = deriveCurve({ curveSupply, virtualSol, graduationSol, migrationReserve, sellThroughBps });
    const args: CreateCurveArgs = {
      virtualSol, virtualToken: d.virtualToken, curveSupply, migrationTokens: d.migrationTokens, graduationSol, migrationReserve,
      platformFeeBps: p.platformFeeBps, creatorFeeBps: Math.round(Math.max(0, num(f.creatorFeePct)) * 100),
      maxBuySol: solToLamports(f.maxBuy),
      maxSellTokens: num(f.maxSellPct) > 0 ? pctOf(p.supply, num(f.maxSellPct)) : 0n,
      maxWalletTokens: num(f.maxWalletPct) > 0 ? pctOf(p.supply, num(f.maxWalletPct)) : 0n,
      startTs: p.now + Math.max(0, Math.round(num(f.startDelayMin))) * 60,
      protectionSeconds: Math.max(0, Math.round(num(f.protectionMin))) * 60, protectionMaxBuySol: solToLamports(f.protectionMaxBuy),
      protectionNoSell: f.noSell, protectionOneBuyPerSlot: f.oneBuyPerSlot,
      lpMode: f.lpMode, lpLockSeconds: f.lpMode === "lock" ? Math.round(num(f.lockDays)) * 86_400 : 0,
    };
    const deposit = curveSupply + d.migrationTokens;
    return {
      args, err: validateCurveArgs(args, p.now), deposit, overBalance: deposit > p.balance, retained: deposit > p.balance ? 0n : p.balance - deposit,
      startPrice: spotPrice(virtualSol, d.virtualToken, p.decimals),
      gradPrice: spotPrice(virtualSol + graduationSol, d.virtualToken - d.soldAtGraduation, p.decimals),
      sold: d.soldAtGraduation, burned: curveSupply - d.soldAtGraduation, poolSol: graduationSol - migrationReserve,
    };
  } catch { return { error: "math" }; }
}

/** Which step holds a form field: used to send the creator back to the step that needs fixing. */
export const STEP_OF_ERROR: Record<CurveArgsError, WizardStep> = {
  feeTooHigh: "mechanics", zero: "mechanics", supplyAboveVirtual: "mechanics", reserveTooSmall: "mechanics", graduationTooSmall: "mechanics",
  thresholdBeyondSupply: "mechanics", migrationTokensTooFew: "mechanics", math: "mechanics", startWindow: "protection",
  protectionTooLong: "protection", lpLockRange: "liquidity",
};

/** Saved form state: only plain, non-secret values. Anything malformed falls back to the defaults. */
export type SavedWizard = { v: 1; mint: string; template: TemplateId; mode: "beginner" | "advanced"; step: WizardStep; form: LaunchForm };
export function parseSavedWizard(raw: string | null): SavedWizard | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<SavedWizard>;
    if (s?.v !== 1 || typeof s.form !== "object" || !s.form) return null;
    const form = { ...BASE };
    for (const k of Object.keys(BASE) as (keyof LaunchForm)[]) {
      const v = (s.form as Record<string, unknown>)[k];
      if (typeof v === typeof BASE[k]) (form as Record<string, unknown>)[k] = typeof v === "string" ? v.slice(0, 16) : v;
    }
    if (form.lpMode !== "burn" && form.lpMode !== "lock") form.lpMode = "burn";
    return {
      v: 1, form,
      mint: typeof s.mint === "string" ? s.mint.slice(0, 64) : "",
      template: TEMPLATE_IDS.includes(s.template as TemplateId) ? (s.template as TemplateId) : "beginner",
      mode: s.mode === "advanced" ? "advanced" : "beginner",
      step: WIZARD_STEPS.includes(s.step as WizardStep) ? (s.step as WizardStep) : "start",
    };
  } catch { return null; }
}
