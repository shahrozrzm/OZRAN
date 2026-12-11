import type { NextRequest } from "next/server";
import { ok, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { run } from "@/lib/sim/launch";

/**
 * Server-side run of the Launch Simulator: validates the configuration with the same rules as the page and returns
 * the result (used for the exported report). Simulation only: no chain access, no database, no signing.
 */
const MAX_BODY = 4_096;

export const POST = route(async (req: NextRequest) => {
  await enforceRateLimit(`sim:${clientIp(req)}`, 60, 60_000);
  // Checked on the bytes actually read, not only the declared length (a chunked body has none).
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) throw Errors.badRequest("Body too large");
  const text = await req.text();
  if (text.length > MAX_BODY) throw Errors.badRequest("Body too large");
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw Errors.badRequest("Body must be valid JSON"); }
  const r = run(body);
  if (!r.ok) throw Errors.badRequest("Invalid simulation input", { errors: r.errors });
  return ok(r.result);
});
