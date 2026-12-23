import { clientIp, ok, route } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { hubSettings } from "@/lib/server/site-content";

/** Display settings of the $OZRN page: hidden optional sections and the progress note. Never a price, address or amount. */
export const GET = route(async (req) => {
  await enforceRateLimit(`token-hub:${clientIp(req)}`, 60, 60_000);
  return ok(await cached("platform:token-hub", 60_000, hubSettings));
});
