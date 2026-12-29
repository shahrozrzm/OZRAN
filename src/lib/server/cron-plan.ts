/**
 * Which jobs each Cron Trigger runs (worker.ts `scheduled`, triggers in wrangler.jsonc). Framework-free on purpose:
 * worker.ts imports it outside the Next.js bundle.
 *
 * Why the 5-minute jobs can be split (BUG-002, docs/BUG002_FINAL_REPORT.md §3 option 2): on the Workers Free plan
 * every invocation may use 10 ms of CPU. Price alerts, the monitor and the curve upkeep used to share one invocation
 * (about 450 ms together). Split, each runs in its own invocation a minute apart, so each carries about a third of the
 * CPU and a killed run loses one job instead of three. Each job is still above 10 ms: this lowers kills, it does not
 * remove them.
 *
 * The split is switched on by the Worker variable `CRON_SPLIT = "on"`, in a deploy of its own, only after Workers Logs
 * show the two extra triggers firing with exactly these strings. Reason: wrangler uploads the code first and the
 * schedules second. If the schedules update failed, code with the split on would never run the monitor (which also
 * records token creations whose page was closed, BUG-005) or the curve upkeep. With `CRON_SPLIT` unset, the 5-minute
 * trigger runs all three jobs as before and the two extra triggers do nothing.
 *
 * Rollout: the triggers went live on 2026-12-18 with the split off and were seen firing; the split was then switched
 * on in wrangler.jsonc `vars` in a deploy of its own. To go back, set `CRON_SPLIT` to anything but "on" and deploy.
 */
export const EVERY_MINUTE = "* * * * *";
export const EVERY_FIVE = "*/5 * * * *";
/** Minutes 1, 6, 11, …: one minute after the 5-minute trigger. Explicit lists: the documented minute syntax. */
export const MONITOR_SLOT = "1,6,11,16,21,26,31,36,41,46,51,56 * * * *";
/** Minutes 2, 7, 12, …: two minutes after the 5-minute trigger. */
export const CURVES_SLOT = "2,7,12,17,22,27,32,37,42,47,52,57 * * * *";

export const CRON_JOBS = ["copy-automation", "webhooks", "price-alerts", "monitor", "curves"] as const;
export type CronJob = (typeof CRON_JOBS)[number];

/** True when the Worker variable switches the split on. Anything but "on" keeps the old grouping. */
export function cronSplitOn(value: unknown): boolean {
  return value === "on";
}

/** The /api/cron/<job> routes to call for one trigger. An unknown trigger runs nothing. */
export function cronJobs(cron: string | undefined, split: boolean): CronJob[] {
  switch (cron) {
    case EVERY_MINUTE:
      return ["copy-automation", "webhooks"];
    case EVERY_FIVE:
      return split ? ["price-alerts"] : ["price-alerts", "monitor", "curves"];
    case MONITOR_SLOT:
      return split ? ["monitor"] : [];
    case CURVES_SLOT:
      return split ? ["curves"] : [];
    default:
      return [];
  }
}
