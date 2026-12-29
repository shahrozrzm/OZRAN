import { timingSafeEqual } from "node:crypto";
import { ok, route, Errors } from "@/lib/server/api";
import { serverEnv } from "@/lib/env";
import { cronKey } from "@/lib/alerts/rules";
import { runCopyAutomation } from "@/lib/swig/executor";

/** Automated copy-trading buys (Swig executor). Called by the Worker's scheduled job; off unless configured, never on mainnet. */
export const POST = route(async (req) => {
  const secret = serverEnv().sessionSecret;
  const given = req.headers.get("x-ozran-cron") ?? "";
  const want = secret ? await cronKey(secret) : "";
  if (!want || given.length !== want.length || !timingSafeEqual(Buffer.from(given), Buffer.from(want))) throw Errors.unauthorized();
  return ok(await runCopyAutomation());
});
