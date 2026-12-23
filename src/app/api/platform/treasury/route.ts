import { clientIp, ok, route } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { cached } from "@/lib/market/cache";
import { officialWallets } from "@/lib/server/treasury";

/** OZRAN's own wallets by purpose, with balances and latest movements from the chain. Shared for ten minutes. */
export const GET = route(async (req) => {
  await enforceRateLimit(`network:treasury:${clientIp(req)}`, 30, 60_000);
  return ok({ wallets: await cached("platform:treasury", 600_000, officialWallets) });
});
