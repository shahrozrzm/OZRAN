import { z } from "zod";
import { ok, parseQuery, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { cached } from "@/lib/market/cache";
import { creatorProfile } from "@/lib/server/curve-views";

/** Public creator profile: launches, LP outcomes, own-curve selling, locks and project records. No numeric score. */
export const GET = route<{ params: Promise<{ wallet: string }> }>(async (req, { params }) => {
  await enforceRateLimit(`creator:${clientIp(req)}`, 60, 60_000);
  const wallet = zAddress.parse((await params).wallet);
  const { network } = parseQuery(req, z.object({ network: zNetwork.default("devnet") }));
  return ok(await cached(`creator:${network}:${wallet}`, 30_000, () => creatorProfile(network, wallet)));
});
