/**
 * When the scheduled jobs may wake the database (docs/DATABASE_SLEEP.md). Framework-free: worker.ts imports it outside
 * the Next.js bundle.
 *
 * Why: the Neon Free plan gives 100 CU-hours a month (400 hours at the smallest size) and suspends a database only
 * after 5 minutes without queries. The jobs used to query every minute, so the database never slept, the allowance ran
 * out and production lost its database on 2026-12-22, while every one of those runs had found nothing to do.
 *
 * The rule: each trigger does its work in a short slot every 30 minutes. In between it runs only while there is a
 * reason: someone changed something in the last 15 minutes, or a copy automation is on. The reason is kept in Workers
 * KV (binding DB_WAKE), which costs no database time. Without the binding only this instance's memory is used, so the
 * jobs fall back towards the 30-minute slots; they never fall back to running all the time.
 */
import { CURVES_SLOT, MONITOR_SLOT } from "./cron-plan";

const MIN = 60_000;
/** The slots repeat this often. Token-creation recovery and the monitor's look-back windows depend on it. */
export const SLOT_MINUTES = 30;
/** A user's change keeps the jobs at full speed this long (webhooks, alerts, recovery of an interrupted creation). */
export const ACTIVE_MS = 15 * MIN;
/** Copy automations renew the full speed in steps of this length, */
export const AUTOMATION_STEP_MS = 30 * MIN;
/** and at most this long per calendar month (UTC), so one automation cannot use up the whole site's database. */
export const AUTOMATION_BUDGET_MS = 120 * 60 * MIN;
const RENEW_BEFORE_MS = 5 * MIN;

export type WakeState = { until: number; month: string; automationMs: number };
export type WakeStore = { get(key: string): Promise<string | null>; put(key: string, value: string): Promise<void> };

const KEY = "db-wake";
const monthOf = (now: number) => new Date(now).toISOString().slice(0, 7);

export function parseState(raw: string | null | undefined): WakeState | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<WakeState>;
    if (!Number.isFinite(v.until) || typeof v.month !== "string" || !Number.isFinite(v.automationMs)) return null;
    return { until: v.until!, month: v.month, automationMs: v.automationMs! };
  } catch {
    return null;
  }
}

/** True in the trigger's own slot: minute 0 and 30, one minute later for the monitor, two for the curve upkeep. */
export function inSlot(cron: string | undefined, at: number): boolean {
  const offset = cron === MONITOR_SLOT ? 1 : cron === CURVES_SLOT ? 2 : 0;
  return new Date(at).getUTCMinutes() % SLOT_MINUTES === offset;
}

/** The state after a user's change, or null when it is already covered (so KV is written at most every few minutes). */
export function afterChange(state: WakeState | null, now: number): WakeState | null {
  if (state && state.until - now > ACTIVE_MS - RENEW_BEFORE_MS) return null;
  const month = monthOf(now);
  return { until: now + ACTIVE_MS, month, automationMs: state?.month === month ? state.automationMs : 0 };
}

/** The state after a copy-automation run that saw `automations` active, or null for no change. */
export function afterAutomations(state: WakeState | null, automations: number, now: number): WakeState | "budget" | null {
  if (automations <= 0 || (state && state.until - now > RENEW_BEFORE_MS)) return null;
  const month = monthOf(now);
  const used = state?.month === month ? state.automationMs : 0;
  if (used >= AUTOMATION_BUDGET_MS) return "budget";
  return { until: now + AUTOMATION_STEP_MS + RENEW_BEFORE_MS, month, automationMs: used + AUTOMATION_STEP_MS };
}

/** Active automations in the copy-automation job's response body; 0 for anything unexpected. */
export function automationsIn(body: string): number {
  try {
    const runs = (JSON.parse(body) as { data?: { runs?: { automations?: unknown }[] } }).data?.runs;
    return Array.isArray(runs) ? runs.reduce((n, r) => n + (typeof r.automations === "number" ? r.automations : 0), 0) : 0;
  } catch {
    return 0;
  }
}

/** POSTs that say nothing about a user's data: reports, RPC and quotes, the jobs themselves, the copy webhook, the scan bot. */
const QUIET = /^\/api\/(cron|rpc|csp-report|errors|copy-trade\/hook|telegram|trade\/quote)(\/|$)/;
export const isUserChange = (method: string, pathname: string, status: number) =>
  !["GET", "HEAD", "OPTIONS"].includes(method) && pathname.startsWith("/api/") && status < 400 && !QUIET.test(pathname);

/** This instance's copy: saves a KV read per change, and is all there is without the binding. */
let memory: WakeState | null = null;

async function read(store: WakeStore | undefined): Promise<WakeState | null> {
  if (!store) return memory;
  try {
    const s = parseState(await store.get(KEY));
    // KV can be up to a minute behind this instance's own write.
    if (!s || (memory && memory.until > s.until)) return memory ?? s;
    return (memory = s);
  } catch {
    return memory;
  }
}

async function write(store: WakeStore | undefined, state: WakeState) {
  memory = state;
  try { await store?.put(KEY, JSON.stringify(state)); } catch (e) { console.warn("[db-wake] not stored", (e as Error).message.slice(0, 120)); }
}

export async function shouldRun(cron: string | undefined, at: number, store?: WakeStore): Promise<boolean> {
  if (inSlot(cron, at)) return true;
  return ((await read(store))?.until ?? 0) > at;
}

export async function noteChange(store?: WakeStore, now = Date.now()) {
  if (!afterChange(memory, now)) return;
  const next = afterChange(await read(store), now);
  if (next) await write(store, next);
}

export async function noteAutomations(body: string, store?: WakeStore, now = Date.now()) {
  const automations = automationsIn(body);
  if (!automations) return;
  const next = afterAutomations(await read(store), automations, now);
  if (next === "budget") console.warn("[db-wake] monthly automation budget used: automations run every 30 minutes until next month", automations);
  else if (next) await write(store, next);
}

export function __resetWake() { memory = null; }
