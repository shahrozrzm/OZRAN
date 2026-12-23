import { ok, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { ozrnState } from "@/lib/server/ozrn";

/** Launch state of $OZRN: the configured mint, what Mainnet says about it and whether trading may open. Shared for 30 s. */
export const GET = route(async (req) => {
  await enforceRateLimit(`ozrn:${clientIp(req)}`, 60, 60_000);
  return ok(await cached("platform:ozrn", 30_000, () => ozrnState()));
});
