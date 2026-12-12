import { z } from "zod";
import { ok, parseQuery, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { zAddress, zNetwork } from "@/lib/server/validators";
import { liquidityReport } from "@/lib/server/curve-views";

/** Public liquidity verification for a token: Raydium CPMM pools, reserves, LP burned / locked by OZRAN / elsewhere. */
export const GET = route(async (req) => {
  await enforceRateLimit(`liquidity:${clientIp(req)}`, 30, 60_000);
  const q = parseQuery(req, z.object({ network: zNetwork.default("devnet"), mint: zAddress }));
  return ok(await liquidityReport(q.network, q.mint));
});
