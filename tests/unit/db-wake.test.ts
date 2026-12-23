/**
 * The scheduled jobs must let the database sleep (outage of 2026-12-22: the Neon Free allowance ran out because a
 * query ran every minute, day and night, with nothing to do). See src/lib/server/db-wake.ts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CURVES_SLOT, EVERY_FIVE, EVERY_MINUTE, MONITOR_SLOT } from "@/lib/server/cron-plan";
import {
  ACTIVE_MS, AUTOMATION_BUDGET_MS, __resetWake, afterAutomations, afterChange, automationsIn, inSlot, isUserChange,
  noteAutomations, noteChange, parseState, shouldRun, type WakeStore,
} from "@/lib/server/db-wake";

const MIN = 60_000, HOUR = 60 * MIN;
const T0 = Date.UTC(2027, 0, 1);
const store = () => {
  const m = new Map<string, string>();
  const s = { gets: 0, puts: 0, async get(k: string) { s.gets++; return m.get(k) ?? null; }, async put(k: string, v: string) { s.puts++; m.set(k, v); } };
  return s;
};
/** Which triggers fire in a given minute of the hour. */
const fires = (minute: number) => [EVERY_MINUTE, ...(minute % 5 === 0 ? [EVERY_FIVE] : []), ...(minute % 5 === 1 ? [MONITOR_SLOT] : []), ...(minute % 5 === 2 ? [CURVES_SLOT] : [])];
const body = (n: number) => JSON.stringify({ ok: true, data: { runs: [{ network: "devnet", automations: n }] } });

/** Runs the schedule minute by minute; returns the hours the database is awake (it sleeps 5 minutes after a query). */
async function simulate(days: number, automations: number, s: WakeStore | undefined, changesAt: (minute: number) => boolean = () => false) {
  let awake = 0, last = -Infinity;
  for (let i = 0; i < days * 1440; i++) {
    const at = T0 + i * MIN;
    if (changesAt(i)) { await noteChange(s, at); last = i; }
    for (const cron of fires(i % 60)) {
      if (!(await shouldRun(cron, at, s))) continue;
      last = i;
      if (cron === EVERY_MINUTE) await noteAutomations(body(automations), s, at);
    }
    if (i - last <= 5) awake++;
  }
  return awake / 60;
}

beforeEach(() => { __resetWake(); vi.restoreAllMocks(); });

describe("database time in a month (Neon Free: 400 hours at the smallest size)", () => {
  it("nothing to do: asleep most of the time, less than half the allowance", async () => {
    const hours = await simulate(31, 0, store());
    expect(hours).toBeGreaterThan(100);
    expect(hours).toBeLessThan(200);
  });

  it("a copy automation left on all month cannot use up the allowance", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const hours = await simulate(31, 1, store());
    expect(hours).toBeLessThan(340);
    expect(warn).toHaveBeenCalled(); // the budget end is logged
  });

  it("without the KV binding it falls back to the slots, never to running all the time", async () => {
    expect(await simulate(31, 0, undefined)).toBeLessThan(200);
  });

  it("KV writes stay far below the free 1,000 a day, even with changes every minute", async () => {
    const s = store();
    await simulate(1, 1, s, () => true);
    expect(s.puts).toBeLessThan(400);
  });
});

describe("jobs still run when there is work", () => {
  it("every job runs in its own slot twice an hour, whatever the state", () => {
    for (const cron of [EVERY_MINUTE, EVERY_FIVE, MONITOR_SLOT, CURVES_SLOT]) {
      const n = Array.from({ length: 60 }, (_, i) => i).filter((i) => fires(i).includes(cron) && inSlot(cron, T0 + i * MIN)).length;
      expect(n, cron).toBe(2);
    }
  });

  it("a user's change brings back the full speed for 15 minutes, on every instance", async () => {
    const s = store(), at = T0 + 7 * MIN;
    expect(await shouldRun(EVERY_MINUTE, at, s)).toBe(false);
    await noteChange(s, at);
    __resetWake(); // another instance: only KV knows
    expect(await shouldRun(EVERY_MINUTE, at + MIN, s)).toBe(true);
    expect(await shouldRun(EVERY_FIVE, at + 13 * MIN, s)).toBe(true);
    expect(await shouldRun(EVERY_MINUTE, at + ACTIVE_MS, s)).toBe(false);
  });

  it("an active automation runs every minute (signals are only followed for 3 minutes)", async () => {
    const s = store();
    let runs = 0;
    for (let i = 0; i < 24 * 60; i++) {
      if (!(await shouldRun(EVERY_MINUTE, T0 + i * MIN, s))) continue;
      runs++;
      await noteAutomations(body(2), s, T0 + i * MIN);
    }
    expect(runs).toBe(24 * 60);
  });

  it("the automation budget starts again each month", () => {
    const used = { until: 0, month: "2027-01", automationMs: AUTOMATION_BUDGET_MS };
    expect(afterAutomations(used, 1, T0 + 5 * HOUR)).toBe("budget");
    expect(afterAutomations(used, 1, Date.UTC(2027, 1, 1))).toMatchObject({ month: "2027-02", automationMs: 30 * MIN });
    expect(afterAutomations(used, 0, T0)).toBeNull();
  });

  it("a change keeps the automation time already counted", () => {
    expect(afterChange({ until: 0, month: "2027-01", automationMs: 5 }, T0)).toEqual({ until: T0 + ACTIVE_MS, month: "2027-01", automationMs: 5 });
  });

  it("a KV failure does not stop the slots or throw", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const bad: WakeStore = { get: () => Promise.reject(new Error("kv down")), put: () => Promise.reject(new Error("kv down")) };
    expect(await shouldRun(EVERY_MINUTE, T0, bad)).toBe(true);
    expect(await shouldRun(EVERY_MINUTE, T0 + MIN, bad)).toBe(false);
    await expect(noteChange(bad, T0)).resolves.toBeUndefined();
  });
});

describe("inputs", () => {
  it("only successful user changes count", () => {
    expect(isUserChange("POST", "/api/price-alerts", 200)).toBe(true);
    expect(isUserChange("DELETE", "/api/price-alerts/1", 200)).toBe(true);
    expect(isUserChange("GET", "/api/price-alerts", 200)).toBe(false);
    expect(isUserChange("POST", "/api/price-alerts", 401)).toBe(false);
    for (const p of ["/api/rpc/devnet", "/api/csp-report", "/api/errors", "/api/cron/monitor", "/api/copy-trade/hook"]) expect(isUserChange("POST", p, 200), p).toBe(false);
  });

  it("bad stored values and job answers are ignored", () => {
    for (const v of [null, "", "x", "{}", '{"until":"1","month":"2027-01","automationMs":0}']) expect(parseState(v)).toBeNull();
    for (const v of ["", "[]", '{"data":{"off":true}}', '{"data":{"runs":[{}]}}']) expect(automationsIn(v)).toBe(0);
    expect(automationsIn(body(3))).toBe(3);
  });

  it("the Worker asks before it runs a job, and the deploy adds the binding", () => {
    const root = join(import.meta.dirname, "../..");
    const worker = readFileSync(join(root, "worker.ts"), "utf8");
    expect(worker.indexOf("await shouldRun(event.cron")).toBeGreaterThan(0);
    expect(worker.indexOf("await shouldRun(event.cron")).toBeLessThan(worker.indexOf("for (const job of jobs)"));
    expect(readFileSync(join(root, "wrangler.jsonc"), "utf8")).toMatch(/^ {2}\/\/ DB_WAKE_BINDING/m);
    expect(readFileSync(join(root, ".github/workflows/deploy-cloudflare.yml"), "utf8")).toContain("ozran-db-wake");
  });
});
