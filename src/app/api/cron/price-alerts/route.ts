import { timingSafeEqual } from "node:crypto";
import { ok, route, Errors } from "@/lib/server/api";
import { serverEnv } from "@/lib/env";
import { checkPriceAlerts } from "@/lib/alerts/check";
import { cronKey } from "@/lib/alerts/rules";

/** Called by the Worker's scheduled (cron) handler every 5 minutes. Requires the derived cron key. */
export const POST = route(async (req) => {
  const secret = serverEnv().sessionSecret;
  const given = req.headers.get("x-ozran-cron") ?? "";
  const want = secret ? await cronKey(secret) : "";
  if (!want || given.length !== want.length || !timingSafeEqual(Buffer.from(given), Buffer.from(want))) throw Errors.unauthorized();
  return ok(await checkPriceAlerts());
});
