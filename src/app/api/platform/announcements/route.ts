import { z } from "zod";
import { ok, route, clientIp, parseQuery, serialize } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { publicAnnouncements } from "@/lib/server/site-content";
import { ANNOUNCEMENT_TOPICS } from "@/lib/site-content";

const Query = z.object({ topic: z.enum(ANNOUNCEMENT_TOPICS).optional() });

/** Published announcements, newest first. Shared for 60 s. */
export const GET = route(async (req) => {
  await enforceRateLimit(`announcements:${clientIp(req)}`, 60, 60_000);
  const { topic } = parseQuery(req, Query);
  return ok(serialize({ announcements: await cached(`platform:announcements:${topic ?? "all"}`, 60_000, () => publicAnnouncements(topic)) }));
});
