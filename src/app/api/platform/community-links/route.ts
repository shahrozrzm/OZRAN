import { ok, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { extraLinks } from "@/lib/server/site-content";
import { OFFICIAL_LINKS } from "@/lib/site-content";

/** Official links (from the code) and the extra community links added by administrators. Shared for 60 s. */
export const GET = route(async (req) => {
  await enforceRateLimit(`community-links:${clientIp(req)}`, 60, 60_000);
  return ok({ official: OFFICIAL_LINKS, extra: await cached("platform:community-links", 60_000, extraLinks) });
});
