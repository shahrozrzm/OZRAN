import { z } from "zod";
import { ok, parseQuery, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { allSales } from "@/lib/server/launchpad-room";

/** Public: every OZRAN sale on the network, read from the chain, each with its Integrity Passport grade. */
export const GET = route(async (req) => {
  await enforceRateLimit(`all-sales:${clientIp(req)}`, 30, 60_000);
  const { network } = parseQuery(req, z.object({ network: z.enum(["devnet", "mainnet"]).default("devnet") }));
  return ok({ items: await allSales(network) });
});
