import { ok, parseQuery, route, clientIp } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { jupQuote } from "@/lib/trade/jupiter";
import { QuoteQuery } from "@/lib/trade/validate";

/** Live Jupiter quote (mainnet). Read-only; nothing is signed or executed. */
export const GET = route(async (req) => {
  enforceRateLimit(`quote:${clientIp(req)}`, 90, 60_000);
  const q = parseQuery(req, QuoteQuery);
  const quote = await upstream(() => jupQuote(q));
  return ok({ quote, fetchedAt: new Date().toISOString() });
});
