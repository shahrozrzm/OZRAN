import { z } from "zod";
import { ok, parseQuery, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { getFee } from "@/lib/server/fees";
import { cached } from "@/lib/market/cache";

/**
 * The OZRAN swap fee for trades the browser builds itself (Raydium CPMM pools on Devnet and Mainnet): the rate and the
 * treasury it goes to. Public: both are shown on the fees page. Null when no fee is configured for that network.
 */
export const GET = route(async (req) => {
  await enforceRateLimit(`quote:${clientIp(req)}`, 90, 60_000);
  const { network } = parseQuery(req, z.object({ network: z.enum(["devnet", "mainnet"]) }));
  const fee = await cached(`fee:trading_bps:${network}`, 60_000, () => getFee("trading_bps", network));
  return ok({ fee: fee.configured && fee.treasury && fee.bps > 0 ? { bps: fee.bps, treasury: fee.treasury } : null, status: { reason: fee.configured && fee.bps <= 0 ? "zero_rate" : fee.reason, row: fee.row } });
});
