import { timingSafeEqual } from "node:crypto";
import { ok, route, Errors } from "@/lib/server/api";
import { serverEnv } from "@/lib/env";
import { cronKey } from "@/lib/alerts/rules";
import { runMonitor } from "@/lib/ops/monitor";

/** Monitoring checks. Called by the Worker's scheduled job every 5 minutes; requires the derived cron key. */
export const POST = route(async (req) => {
  const secret = serverEnv().sessionSecret;
  const given = req.headers.get("x-ozran-cron") ?? "";
  const want = secret ? await cronKey(secret) : "";
  if (!want || given.length !== want.length || !timingSafeEqual(Buffer.from(given), Buffer.from(want))) throw Errors.unauthorized();
  const results = await runMonitor();
  return ok({ results: results.map((r) => ({ check: r.check, ok: r.ok })) });
});
