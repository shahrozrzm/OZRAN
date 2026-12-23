import { ok, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { cached } from "@/lib/market/cache";
import { tokenTrades } from "@/lib/server/token-trades";
import { OZRN_MINT } from "@/lib/ozrn";

/** Latest trades in the largest $OZRN pool (GeckoTerminal, third-party data). Empty before launch. Shared for 60 s. */
export const GET = route(async (req) => {
  await enforceRateLimit(`ozrn-activity:${clientIp(req)}`, 60, 60_000);
  const mint = OZRN_MINT;
  if (!mint) return ok({ pool: null, trades: [] });
  return ok(await cached("platform:ozrn:activity", 60_000, () => upstream(() => tokenTrades(mint))));
});
