import { timingSafeEqual } from "node:crypto";
import { ok, route, Errors } from "@/lib/server/api";
import { serverEnv } from "@/lib/env";
import { cronKey } from "@/lib/alerts/rules";
import { runMonitor } from "@/lib/ops/monitor";
import { logEvent } from "@/lib/server/api";
import { privacyDue, runPrivacyRetention, runRetention } from "@/lib/server/retention";
import { reconcileCreations } from "@/lib/server/token-creations";
import { scanFeeWallets } from "@/lib/server/fee-scan";

/**
 * Monitoring checks, then data retention (see retention.ts; once a day also the time limits for personal data), then
 * recovery of token creations whose page was closed after signing (see reconcileCreations) and receipts for fees that
 * have none yet (see fee-scan.ts). Called by the Worker's scheduled job at least every 30 minutes; requires the derived
 * cron key.
 */
export const POST = route(async (req) => {
  const secret = serverEnv().sessionSecret;
  const given = req.headers.get("x-ozran-cron") ?? "";
  const want = secret ? await cronKey(secret) : "";
  if (!want || given.length !== want.length || !timingSafeEqual(Buffer.from(given), Buffer.from(want))) throw Errors.unauthorized();
  const results = await runMonitor();
  // Retention must never break monitoring: a failure is logged and reported, not thrown.
  const retention = await runRetention().catch((e: Error) => { logEvent("error", "retention failed", { error: e.message }); return null; });
  const privacy = privacyDue(new Date()) ? await runPrivacyRetention().catch((e: Error) => { logEvent("error", "privacy retention failed", { error: e.message }); return null; }) : undefined;
  if (privacy) logEvent("info", "privacy retention", privacy);
  // Same rule for token-creation recovery: logged and reported as null, never thrown.
  const creations = await reconcileCreations().catch((e: Error) => { logEvent("error", "token creation recovery failed", { error: e.message }); return null; });
  // After the creations, so that a creation recovered in this run already has its receipt.
  const fees = await scanFeeWallets().catch((e: Error) => { logEvent("error", "fee scan failed", { error: e.message }); return null; });
  return ok({ results: results.map((r) => ({ check: r.check, ok: r.ok })), retention, privacy, creations, fees });
});
