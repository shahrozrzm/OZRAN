import { ok, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { cgFxRates } from "@/lib/market/providers/coingecko";
import { cached } from "@/lib/market/cache";

/** Currency rates per US dollar for showing prices in another currency (CoinGecko). Shared for an hour. */
export const GET = route(async (req) => {
  await enforceRateLimit(`fx:${clientIp(req)}`, 30, 60_000);
  return ok(await upstream(() => cached("market:fx", 60 * 60_000, cgFxRates, { shared: true })));
});
