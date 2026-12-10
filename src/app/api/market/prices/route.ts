import { ok, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { getPrices } from "@/lib/market";

export const GET = route(async (req) => {
  await enforceRateLimit(`market:${clientIp(req)}`, 300, 60_000);
  const ids = (req.nextUrl.searchParams.get("ids") ?? "").split(",").filter(Boolean);
  if (ids.length > 200) throw Errors.badRequest("At most 200 ids");
  return ok({ prices: await upstream(() => getPrices(ids)), source: "jupiter" });
});
