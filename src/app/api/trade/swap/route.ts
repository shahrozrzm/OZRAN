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
import { getFee } from "@/lib/server/fees";
import { swapFeeLamports } from "@/lib/trade/swap-fee";
import { addFeeTransfer, canReceiveLamports } from "@/lib/trade/inject-fee";
import { assertNotPaused } from "@/lib/ops/emergency";

/**
 * Returns an UNSIGNED swap transaction for the user's wallet to review and sign.
 * The quote is re-fetched here so the route and amounts come from Jupiter, not from the browser.
 * When the admin has enabled the trading fee, a SOL-side swap gets one extra, visible transfer to the treasury
 * (amount computed here from Jupiter's quote). The response states the fee so the wallet screen can be checked.
 */
export const POST = route(async (req) => {
  await assertNotPaused("trading");
  if (!publicEnv.mainnetEnabled) throw Errors.unavailable("Swaps require Mainnet, which is disabled on this deployment");
  await enforceRateLimit(`swap:${clientIp(req)}`, 30, 60_000);
  const b = await parseJson(req, z.object({ inputMint: zAddress, outputMint: zAddress, amount: zBaseAmount, slippageBps: zSlippage, wallet: zAddress }));
  if (b.inputMint === b.outputMint) throw Errors.badRequest("Input and output must differ");
  const ctx = await getSession();
  const priority = ctx ? (await db.userSettings.findUnique({ where: { userId: ctx.user.id } }))?.priorityFee ?? "auto" : "auto";
  const quote = await upstream(() => jupQuote(b));
  const swap = await upstream(() => jupSwapTransaction(quote, b.wallet, priority));
  if (swap.simulationError) throw Errors.badRequest("Jupiter could not simulate this swap for your wallet (insufficient balance or an expired route). Refresh the quote and try again.");
  let transaction = swap.swapTransaction;
  let platformFee: { lamports: string; bps: number; treasury: string } | null = null;
  const fee = await getFee("trading_bps", "mainnet");
  const lamports = fee.configured && fee.treasury ? swapFeeLamports(quote, fee.bps) : 0n;
  if (lamports > 0n && fee.treasury !== b.wallet && (await canReceiveLamports(fee.treasury!, lamports))) {
    const withFee = await addFeeTransfer(transaction, b.wallet, fee.treasury!, lamports).catch((e: Error) => { console.error("[swap] fee transfer not added", e.message); return null; });
    if (withFee) { transaction = withFee; platformFee = { lamports: lamports.toString(), bps: fee.bps, treasury: fee.treasury! }; }
  }
  return ok({ quote, transaction, platformFee, lastValidBlockHeight: swap.lastValidBlockHeight, prioritizationFeeLamports: swap.prioritizationFeeLamports ?? null });
});
