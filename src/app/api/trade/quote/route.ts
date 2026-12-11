import { ok, parseQuery, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { jupQuote } from "@/lib/trade/jupiter";
import { QuoteQuery } from "@/lib/trade/validate";
import { getFee } from "@/lib/server/fees";
import { swapFeeLamports } from "@/lib/trade/swap-fee";

/** Live Jupiter quote (mainnet). Read-only; nothing is signed or executed. */
export const GET = route(async (req) => {
  await enforceRateLimit(`quote:${clientIp(req)}`, 90, 60_000);
  const q = parseQuery(req, QuoteQuery);
  const quote = await upstream(() => jupQuote(q));
  // The OZRAN fee this swap would carry (same rule the swap route applies), so it is shown before review.
  // Uncached, like the swap route: a rate change must not make the two disagree (the browser then refuses the swap).
  const fee = await getFee("trading_bps", "mainnet");
  const lamports = fee.configured ? swapFeeLamports(quote, fee.bps) : 0n;
  return ok({ quote, platformFee: lamports > 0n ? { lamports: lamports.toString(), bps: fee.bps } : null, fetchedAt: new Date().toISOString() });
});
