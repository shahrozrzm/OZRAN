import { z } from "zod";
import { ok, parseJson, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { recordError } from "@/lib/server/errors";

/** Browser error reports (already scrubbed in the browser; scrubbed again on the server). No auth: errors also happen signed out. */
export const POST = route(async (req) => {
  await enforceRateLimit(`errors:${clientIp(req)}`, 20, 60_000);
  const b = await parseJson(req, z.object({
    message: z.string().max(1000),
    stack: z.string().max(6000).optional(),
    path: z.string().max(500).optional(),
  }));
  await recordError({ source: "client", message: b.message, stack: b.stack, path: b.path });
  return ok({ received: true });
});
