/**
 * BUG-002 option 2: which Cron Trigger runs which job (src/lib/server/cron-plan.ts, worker.ts, wrangler.jsonc).
 * The safety property: whatever the CRON_SPLIT state, every job runs on some trigger, and none runs twice per period.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CRON_JOBS, CURVES_SLOT, EVERY_FIVE, EVERY_MINUTE, MONITOR_SLOT, cronJobs, cronSplitOn } from "@/lib/server/cron-plan";

const root = join(import.meta.dirname, "../..");
/** wrangler.jsonc: drop whole-line // comments (no value in this file contains a comment), then parse. */
function wranglerConfig(): { triggers: { crons: string[] }; vars: Record<string, string> } {
  const text = readFileSync(join(root, "wrangler.jsonc"), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  return JSON.parse(text);
}
const minutes = (cron: string) => cron.split(" ")[0].split(",").map(Number);

describe("cron plan", () => {
  it("every minute: copy automation and webhooks, whatever the split", () => {
    expect(cronJobs(EVERY_MINUTE, false)).toEqual(["copy-automation", "webhooks"]);
    expect(cronJobs(EVERY_MINUTE, true)).toEqual(["copy-automation", "webhooks"]);
  });

  it("split off (default): the 5-minute trigger runs all three jobs and the extra triggers do nothing", () => {
    expect(cronJobs(EVERY_FIVE, false)).toEqual(["price-alerts", "monitor", "curves"]);
    expect(cronJobs(MONITOR_SLOT, false)).toEqual([]);
    expect(cronJobs(CURVES_SLOT, false)).toEqual([]);
  });

  it("split on: one job per trigger", () => {
    expect(cronJobs(EVERY_FIVE, true)).toEqual(["price-alerts"]);
    expect(cronJobs(MONITOR_SLOT, true)).toEqual(["monitor"]);
    expect(cronJobs(CURVES_SLOT, true)).toEqual(["curves"]);
  });

  it("an unknown or missing trigger runs nothing (it used to fall through to the copy-trading executor)", () => {
    for (const split of [false, true]) {
      expect(cronJobs(undefined, split)).toEqual([]);
      expect(cronJobs("", split)).toEqual([]);
      expect(cronJobs("*/5 * * * * ", split)).toEqual([]);
      expect(cronJobs("1-59/5 * * * *", split)).toEqual([]);
    }
  });

  it("only the exact value \"on\" switches the split on", () => {
    expect(cronSplitOn("on")).toBe(true);
    for (const v of [undefined, "", "ON", "true", "1", true, "on "]) expect(cronSplitOn(v)).toBe(false);
  });

  it("the slots are one and two minutes after each 5-minute run, every 5 minutes, never overlapping", () => {
    expect(minutes(MONITOR_SLOT)).toEqual(Array.from({ length: 12 }, (_, i) => i * 5 + 1));
    expect(minutes(CURVES_SLOT)).toEqual(Array.from({ length: 12 }, (_, i) => i * 5 + 2));
  });
});

describe("wrangler.jsonc against the plan", () => {
  const cfg = wranglerConfig();

  it("declares exactly the four triggers the plan knows, within the Free plan's 5 per account", () => {
    expect([...cfg.triggers.crons].sort()).toEqual([EVERY_MINUTE, EVERY_FIVE, MONITOR_SLOT, CURVES_SLOT].sort());
  });

  for (const split of [false, true]) {
    it(`split ${split ? "on" : "off"}: every job runs on exactly one trigger`, () => {
      const all = cfg.triggers.crons.flatMap((c) => cronJobs(c, split));
      expect([...all].sort()).toEqual([...CRON_JOBS].sort());
    });
  }

  it("ships with the split on: switched on in its own deploy, after the new triggers were seen firing", () => {
    // The triggers went live first with the split off (see cron-plan.ts for why). With the split on, the test above
    // fails if a slot trigger is removed from wrangler.jsonc, because its job would then run nowhere.
    expect(cronSplitOn(cfg.vars.CRON_SPLIT)).toBe(true);
  });

  it("worker.ts takes its jobs from the plan, not from a list of its own", () => {
    const src = readFileSync(join(root, "worker.ts"), "utf8");
    expect(src).toContain("cronJobs(event.cron, cronSplitOn(env.CRON_SPLIT))");
    expect(src).not.toMatch(/\["price-alerts"/);
  });
});
