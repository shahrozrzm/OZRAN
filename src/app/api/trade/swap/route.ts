import { z } from "zod";
import { ok, parseJson, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { getSession } from "@/lib/server/session";
import { db } from "@/lib/server/db";
import { jupQuote, jupSwapTransaction } from "@/lib/trade/jupiter";
import { zAddress } from "@/lib/server/validators";
import { zBaseAmount, zSlippage } from "@/lib/trade/validate";
import { publicEnv } from "@/lib/env";

/**
 * Returns an UNSIGNED swap transaction for the user's wallet to review and sign.
 * The quote is re-fetched here so the route and amounts come from Jupiter, not from the browser.
 */
export const POST = route(async (req) => {
  if (!publicEnv.mainnetEnabled) throw Errors.unavailable("Swaps require Mainnet, which is disabled on this deployment");
  enforceRateLimit(`swap:${clientIp(req)}`, 30, 60_000);
  const b = await parseJson(req, z.object({ inputMint: zAddress, outputMint: zAddress, amount: zBaseAmount, slippageBps: zSlippage, wallet: zAddress }));
  if (b.inputMint === b.outputMint) throw Errors.badRequest("Input and output must differ");
  const ctx = await getSession();
  const priority = ctx ? (await db.userSettings.findUnique({ where: { userId: ctx.user.id } }))?.priorityFee ?? "auto" : "auto";
  const quote = await upstream(() => jupQuote(b));
  const swap = await upstream(() => jupSwapTransaction(quote, b.wallet, priority));
  if (swap.simulationError) throw Errors.badRequest("Jupiter could not simulate this swap for your wallet (insufficient balance or an expired route). Refresh the quote and try again.");
  return ok({ quote, transaction: swap.swapTransaction, lastValidBlockHeight: swap.lastValidBlockHeight, prioritizationFeeLamports: swap.prioritizationFeeLamports ?? null });
});
