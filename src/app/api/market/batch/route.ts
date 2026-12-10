import { ok, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { upstream } from "@/lib/server/upstream";
import { getTokensByIds } from "@/lib/market";
import { zAssetId } from "@/lib/server/validators";

/** GET /api/market/batch?ids=<mint|cg:id>,… — market data for up to 100 assets. */
export const GET = route(async (req) => {
  await enforceRateLimit(`market:${clientIp(req)}`, 300, 60_000);
  const ids = (req.nextUrl.searchParams.get("ids") ?? "").split(",").filter(Boolean);
  if (ids.length > 100) throw Errors.badRequest("At most 100 ids");
  for (const id of ids) if (!zAssetId.safeParse(id).success) throw Errors.badRequest(`Invalid asset id: ${id.slice(0, 64)}`);
  const items = ids.length ? await upstream(() => getTokensByIds(ids)) : [];
  return ok({ items, missing: ids.filter((id) => !items.some((t) => t.id === id)), fetchedAt: new Date().toISOString() });
});
