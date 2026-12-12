import { z } from "zod";
import { ok, parseQuery, route, Errors, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress } from "@/lib/server/validators";
import { salePassport } from "@/lib/server/launchpad-room";

/**
 * Public: the Integrity Passport of any OZRAN launchpad sale, read from the chain. Works for sales that are not
 * listed on OZRAN too, so anyone can check a sale before contributing. The fingerprint is a SHA-256 of the facts.
 */
export const GET = route(async (req) => {
  await enforceRateLimit(`passport:${clientIp(req)}`, 30, 60_000);
  const { network, sale } = parseQuery(req, z.object({ network: z.enum(["devnet", "mainnet"]).default("devnet"), sale: zAddress }));
  const p = await salePassport(network, sale);
  if (!p) throw Errors.notFound("OZRAN sale");
  return ok(p);
});
