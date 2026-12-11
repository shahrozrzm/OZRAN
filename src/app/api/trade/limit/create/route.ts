import { z } from "zod";
import { ok, parseJson, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { triggerCreate } from "@/lib/trade/jupiter";
import { zAddress } from "@/lib/server/validators";
import { zBaseAmount } from "@/lib/trade/validate";
import { publicEnv } from "@/lib/env";
import { assertNotPaused } from "@/lib/ops/emergency";

/** Returns an UNSIGNED Jupiter Trigger order transaction for the maker's wallet to sign. */
export const POST = route(async (req) => {
  await assertNotPaused("trading");
  if (!publicEnv.mainnetEnabled) throw Errors.unavailable("Limit orders require Mainnet");
  await enforceRateLimit(`limit:${clientIp(req)}`, 20, 60_000);
  const b = await parseJson(req, z.object({
    wallet: zAddress, inputMint: zAddress, outputMint: zAddress, makingAmount: zBaseAmount, takingAmount: zBaseAmount,
    expiresInHours: z.number().int().min(1).max(24 * 90).optional(),
  }));
  if (b.inputMint === b.outputMint) throw Errors.badRequest("Input and output must differ");
  const expiredAt = b.expiresInHours ? Math.floor(Date.now() / 1000) + b.expiresInHours * 3600 : undefined;
  const r = await upstream(() => triggerCreate({ maker: b.wallet, inputMint: b.inputMint, outputMint: b.outputMint, makingAmount: b.makingAmount, takingAmount: b.takingAmount, expiredAt }));
  return ok(r);
});
