import { ok, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { searchTokens } from "@/lib/market";

export const GET = route(async (req) => {
  await enforceRateLimit(`search:${clientIp(req)}`, 60, 60_000);
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  if (q.trim().length < 2) return ok({ items: [] });
  const items = await upstream(() => searchTokens(q));
  return ok({ items: items.slice(0, 20) });
});
