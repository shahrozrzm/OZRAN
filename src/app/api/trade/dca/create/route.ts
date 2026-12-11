import { z } from "zod";
import { ok, parseJson, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { recurringCreate } from "@/lib/trade/jupiter";
import { zAddress } from "@/lib/server/validators";
import { zBaseAmount } from "@/lib/trade/validate";
import { publicEnv } from "@/lib/env";
import { assertNotPaused } from "@/lib/ops/emergency";

/** Allowed intervals between buys, in seconds: hourly, daily, weekly. */
const INTERVALS = [3600, 86_400, 604_800] as const;

/** Returns an UNSIGNED Jupiter Recurring (DCA) order transaction for the user's wallet to sign. */
export const POST = route(async (req) => {
  await assertNotPaused("trading");
  if (!publicEnv.mainnetEnabled) throw Errors.unavailable("Recurring orders require Mainnet");
  await enforceRateLimit(`dca:${clientIp(req)}`, 20, 60_000);
  const b = await parseJson(req, z.object({
    wallet: zAddress, inputMint: zAddress, outputMint: zAddress,
    inAmount: zBaseAmount.refine((s) => BigInt(s) <= BigInt(Number.MAX_SAFE_INTEGER), "Amount too large"),
    numberOfOrders: z.number().int().min(2).max(100),
    intervalSec: z.number().int().refine((v) => (INTERVALS as readonly number[]).includes(v), "Unsupported interval"),
  }));
  if (b.inputMint === b.outputMint) throw Errors.badRequest("Input and output must differ");
  return ok(await upstream(() => recurringCreate({ user: b.wallet, inputMint: b.inputMint, outputMint: b.outputMint, inAmount: BigInt(b.inAmount), numberOfOrders: b.numberOfOrders, intervalSec: b.intervalSec })));
});
