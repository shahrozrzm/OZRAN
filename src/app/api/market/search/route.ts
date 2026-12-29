import { ok, route, ipKey } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { searchTokens } from "@/lib/market";

export const GET = route(async (req) => {
  await enforceRateLimit(`search:${ipKey(req)}`, 60, 60_000);
  // Signs of code are in no token's name, and the provider's firewall refuses the whole request over them.
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 100).replace(/[\p{Cc}<>"'`\\]+/gu, " ").trim();
  if (q.length < 2) return ok({ items: [] });
  const items = await upstream(() => searchTokens(q));
  return ok({ items: items.slice(0, 20) });
});
