import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CRON_JOBS } from "@/lib/server/cron-plan";

/**
 * BUG-020: GitHub starts scheduled workflows late and drops most of them. Measured on this repository: the nightly backup
 * started 6–19 h after its time, and the 15-minute uptime monitor ran 19 times in 8 days instead of about 800. Each run
 * started the moment GitHub created it, so the delay is GitHub's scheduler, not this repository. GitHub documents that
 * `schedule` events can be delayed under load and some dropped, the start of every hour being the busiest time.
 *
 * What keeps that from reaching users, and what these tests hold in place:
 * - only operations jobs (backup, uptime check, security scans) run on a GitHub schedule. Everything users depend on
 *   runs on Cloudflare Cron Triggers (worker.ts, src/lib/server/cron-plan.ts), which fire on time;
 * - no GitHub schedule starts at minute 0 (GitHub's own advice);
 * - every scheduled workflow can also be started by hand, so a dropped or late run can be replaced at once.
 */
const DIR = ".github/workflows";
const files = readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f)).sort();
const read = (f: string) => readFileSync(`${DIR}/${f}`, "utf8");
const cronsOf = (text: string) => [...text.matchAll(/^\s*-\s*cron:\s*["']([^"']+)["']/gm)].map((m) => m[1].trim());
const scheduled = files.filter((f) => cronsOf(read(f)).length > 0);

/** The minutes (0–59) a cron minute field matches: `*`, `a`, `a-b`, `*\/s`, `a-b/s` and comma lists of them. */
function cronMinutes(field: string): number[] {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const [range, stepText] = part.split("/");
    const step = stepText === undefined ? 1 : Number(stepText);
    let lo: number, hi: number;
    if (range === "*") [lo, hi] = [0, 59];
    else if (range.includes("-")) [lo, hi] = range.split("-").map(Number) as [number, number];
    else [lo, hi] = [Number(range), stepText === undefined ? Number(range) : 59];
    if (![lo, hi, step].every(Number.isInteger) || step < 1 || lo < 0 || hi > 59 || lo > hi) throw new Error(`bad minute field: ${field}`);
    for (let m = lo; m <= hi; m += step) out.add(m);
  }
  return [...out].sort((a, b) => a - b);
}

describe("cronMinutes", () => {
  it("reads the minute forms used in cron", () => {
    expect(cronMinutes("17")).toEqual([17]);
    expect(cronMinutes("7,22,37,52")).toEqual([7, 22, 37, 52]);
    expect(cronMinutes("*/15")).toEqual([0, 15, 30, 45]);
    expect(cronMinutes("1-59/20")).toEqual([1, 21, 41]);
    expect(cronMinutes("*")).toHaveLength(60);
    expect(() => cronMinutes("61")).toThrow();
  });
});

describe("scheduled GitHub workflows (BUG-020)", () => {
  it("only operations jobs run on a GitHub schedule", () => {
    // A new scheduled workflow must be a deliberate choice: anything users depend on belongs in Cloudflare Cron Triggers.
    expect(scheduled).toEqual(["db-backup.yml", "security-scans.yml", "uptime-monitor.yml"]);
  });

  it("user-facing scheduled jobs run on Cloudflare, not from a GitHub workflow", () => {
    for (const job of CRON_JOBS) expect(existsSync(`src/app/api/cron/${job}/route.ts`), job).toBe(true);
    for (const f of files) expect(read(f), f).not.toMatch(/\/api\/cron\//);
    expect(readFileSync("scripts/uptime-check.mjs", "utf8")).not.toMatch(/\/api\/cron\//);
    const wrangler = readFileSync("wrangler.jsonc", "utf8");
    expect(wrangler).toMatch(/"triggers":\s*\{\s*"crons":\s*\[/);
  });

  it("no schedule starts at minute 0, GitHub's busiest time", () => {
    for (const f of scheduled) {
      for (const cron of cronsOf(read(f))) {
        const fields = cron.split(/\s+/);
        expect(fields, `${f}: ${cron}`).toHaveLength(5);
        expect(cronMinutes(fields[0]), `${f}: ${cron}`).not.toContain(0);
      }
    }
  });

  it("every scheduled workflow can also be started by hand", () => {
    for (const f of scheduled) expect(read(f), f).toMatch(/^\s{2}workflow_dispatch:/m);
  });

  it("the jobs that read production never overlap: a late scheduled run waits for a manual one, and the reverse", () => {
    for (const f of ["db-backup.yml", "uptime-monitor.yml"]) {
      const text = read(f);
      expect(text, f).toMatch(/^concurrency:\s*\n\s+group:/m);
      expect(text, f).toMatch(/cancel-in-progress:\s*false/);
      expect(text, f).toMatch(/^\s+timeout-minutes:\s*\d+/m);
    }
  });
});
