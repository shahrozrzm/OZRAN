import { timingSafeEqual } from "node:crypto";
import { ok, route, Errors } from "@/lib/server/api";
import { serverEnv } from "@/lib/env";
import { cronKey } from "@/lib/alerts/rules";
import { db } from "@/lib/server/db";
import { discoverCurves, discoverLocks, syncCurve } from "@/lib/server/curves";
import { crankAllowed, runMigrations } from "@/lib/server/curve-migrator";
import { programDeployedOrUnknown } from "@/lib/server/launchpad-sale";
import type { NetworkId } from "@/lib/env";

/**
 * Bonding-curve upkeep, every 5 minutes from the Worker's scheduled job (requires the derived cron key): find new
 * curves and locks, catch up trades of the curves that changed most recently, and migrate graduated curves.
 */
export const POST = route(async (req) => {
  const secret = serverEnv().sessionSecret;
  const given = req.headers.get("x-ozran-cron") ?? "";
  const want = secret ? await cronKey(secret) : "";
  if (!want || given.length !== want.length || !timingSafeEqual(Buffer.from(given), Buffer.from(want))) throw Errors.unauthorized();
  const report: Record<string, unknown> = {};
  for (const network of ["devnet", "mainnet"] as NetworkId[]) {
    if (!crankAllowed(network)) continue;
    const deployed = await programDeployedOrUnknown(network);
    if (deployed !== true) { report[network] = deployed === false ? "program not deployed" : "program status unknown (RPC error)"; continue; }
    const found = await discoverCurves(network).catch((e) => `error: ${(e as Error).message}`);
    const locks = await discoverLocks(network).catch((e) => `error: ${(e as Error).message}`);
    // Active curves, any curve never synced (one found after it migrated still gets its trade history), and curves
    // migrated in the last day (trades between the last sync and the migration are still caught up).
    const dayAgo = new Date(Date.now() - 86_400_000);
    const active = await db.bondingCurve.findMany({
      where: { network, hidden: false, OR: [{ phase: { not: "MIGRATED" } }, { lastSignature: null }, { migratedAt: { gt: dayAgo } }] }, orderBy: { indexedAt: "asc" }, take: 8, select: { id: true, address: true, lastSignature: true } });
    let synced = 0;
    // One curve failing does not stop the others, but it is logged and reported (it was silently counted as 0).
    const syncErrors: { curve: string; error: string }[] = [];
    for (const c of active) {
      try {
        synced += await syncCurve(network, c);
      } catch (e) {
        const error = (e as Error).message.slice(0, 200);
        console.error("[cron/curves] sync failed", network, c.address, error);
        syncErrors.push({ curve: c.address, error });
      }
    }
    const migrations = await runMigrations(network).catch((e) => [{ error: (e as Error).message }]);
    report[network] = { found, locks, synced, ...(syncErrors.length ? { syncErrors } : {}), migrations };
  }
  return ok(report);
});
