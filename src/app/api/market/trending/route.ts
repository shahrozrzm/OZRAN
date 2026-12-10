import { ok, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { getCategory } from "@/lib/market";

export const GET = route(async (req) => {
  await enforceRateLimit(`market:${clientIp(req)}`, 300, 60_000);
  const interval = (["5m", "1h", "6h", "24h"] as const).find((i) => i === req.nextUrl.searchParams.get("interval")) ?? "1h";
  const items = await upstream(() => getCategory("trending", interval));
  return ok({ items: items.slice(0, 20), interval });
});
