import { z } from "zod";
import { ok, parseQuery, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress } from "@/lib/server/validators";
import { saleActivity } from "@/lib/server/launchpad-room";

/** Public: recent on-chain activity of an OZRAN sale (contributions, refunds, claims), newest first. */
export const GET = route(async (req) => {
  await enforceRateLimit(`sale-activity:${clientIp(req)}`, 60, 60_000);
  const { network, sale } = parseQuery(req, z.object({ network: z.enum(["devnet", "mainnet"]).default("devnet"), sale: zAddress }));
  return ok({ items: await saleActivity(network, sale) });
});
