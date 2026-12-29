import "server-only";
import { db } from "@/lib/server/db";
import { Errors } from "@/lib/server/api";

/**
 * Platform emergency switches (website/server side). Each one stops the OZRAN server from *building or relaying* new
 * transactions of that kind; it never moves, freezes or seizes anyone's funds, and it cannot stop a user from calling
 * an on-chain program directly. On-chain stops are separate and documented in docs/INCIDENT_RESPONSE.md
 * (launchpad: per-sale guardian `set_paused`; trading vault: config admin `admin_set_paused_all`, owner `set_paused`).
 *
 * Withdrawals and refunds are deliberately NOT switchable here: users must always be able to take their own funds out.
 */
export const SWITCHES = ["tokenCreation", "launchpadNew", "launchpadContribute", "trading", "copyAutomation", "uploads"] as const;
export type Switch = (typeof SWITCHES)[number];
export type EmergencyState = Record<Switch, { paused: boolean; reason?: string; at?: string; by?: string }>;

const KEY = "emergency";
const TTL_MS = 10_000;
let cache: { at: number; state: EmergencyState } | null = null;

export const emptyState = (): EmergencyState => Object.fromEntries(SWITCHES.map((s) => [s, { paused: false }])) as EmergencyState;

/** Merges a stored value with the defaults; unknown keys are dropped. Pure, exported for tests. */
export function normalize(raw: unknown): EmergencyState {
  const out = emptyState();
  if (raw && typeof raw === "object") {
    for (const s of SWITCHES) {
      const v = (raw as Record<string, unknown>)[s];
      if (v && typeof v === "object" && (v as { paused?: unknown }).paused === true) {
        const { reason, at, by } = v as { reason?: unknown; at?: unknown; by?: unknown };
        out[s] = { paused: true, reason: typeof reason === "string" ? reason.slice(0, 300) : undefined, at: typeof at === "string" ? at : undefined, by: typeof by === "string" ? by : undefined };
      }
    }
  }
  return out;
}

export async function emergencyState(fresh = false): Promise<EmergencyState> {
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return cache.state;
  // Fails open (nothing paused) when the setting cannot be read: the switches are a convenience stop, not a security boundary.
  const row = await Promise.resolve().then(() => db.systemSetting.findUnique({ where: { key: KEY } })).catch(() => null);
  const state = normalize(row?.value);
  cache = { at: Date.now(), state };
  return state;
}

export async function setSwitch(s: Switch, paused: boolean, actorId: string, reason?: string) {
  const state = await emergencyState(true);
  state[s] = paused ? { paused: true, reason: reason?.slice(0, 300), at: new Date().toISOString(), by: actorId } : { paused: false };
  await db.systemSetting.upsert({ where: { key: KEY }, create: { key: KEY, value: state, updatedById: actorId }, update: { value: state, updatedById: actorId } });
  cache = { at: Date.now(), state };
  return state;
}

/** Throws 503 when the switch is on. Call before building or relaying a transaction of that kind. */
export async function assertNotPaused(s: Switch) {
  const st = (await emergencyState())[s];
  if (st.paused) throw Errors.unavailable(`Temporarily paused by OZRAN operators${st.reason ? `: ${st.reason}` : ""}. Withdrawals and refunds are not affected.`);
}

export function __resetEmergencyCache() { cache = null; }
