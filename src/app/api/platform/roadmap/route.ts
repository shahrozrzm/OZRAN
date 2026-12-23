import { clientIp, ok, route } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { roadmapChanges } from "@/lib/server/roadmap";

/** Status changes made by administrators, newest first, each with its reason and evidence. The items are in the page itself. */
export const GET = route(async (req) => {
  await enforceRateLimit(`roadmap:${clientIp(req)}`, 60, 60_000);
  return ok({ changes: await cached("platform:roadmap", 60_000, () => roadmapChanges()) });
});
