import { z } from "zod";
import { ok, parseJson, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { recurringCancel } from "@/lib/trade/jupiter";
import { zAddress } from "@/lib/server/validators";

/** Returns an UNSIGNED cancel transaction (unused funds return to the user); the user signs it in their wallet. */
export const POST = route(async (req) => {
  await enforceRateLimit(`dca:${clientIp(req)}`, 20, 60_000);
  const b = await parseJson(req, z.object({ wallet: zAddress, order: zAddress }));
  return ok(await upstream(() => recurringCancel(b.wallet, b.order)));
});
