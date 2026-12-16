import { ok, route, clientIp, serialize } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { publicIncidents } from "@/lib/server/incidents";

/** Public incident history for the Security Center and status page. Shared for 30 s. */
export const GET = route(async (req) => {
  await enforceRateLimit(`incidents:${clientIp(req)}`, 60, 60_000);
  return ok(serialize(await cached("platform:incidents", 30_000, () => publicIncidents())));
});
