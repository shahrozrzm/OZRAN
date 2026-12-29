import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { withUserLock } from "@/lib/server/user-lock";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/server/session";
import { getTokensByIds } from "@/lib/market";
import { directionFor } from "@/lib/alerts/rules";
import { zCreateAlert } from "@/lib/alerts/serialize";

const MAX_ACTIVE = 25;

export const GET = route(async () => {
  const { user } = await requireUser();
  const alerts = await db.priceAlert.findMany({ where: { userId: user.id }, orderBy: [{ active: "desc" }, { createdAt: "desc" }], take: 100 });
  return ok({ alerts });
});

/** Create an alert. The asset, symbol and current price come from the server's providers, never from the request. */
export const POST = route(async (req) => {
  const { user } = await requireUser();
  await enforceRateLimit(`price-alert:${user.id}`, 30, 60_000); // each one asks the market data provider for a price
  const b = await parseJson(req, zCreateAlert);
  const assertRoom = async (c: Pick<typeof db, "priceAlert">) => {
    if (await c.priceAlert.count({ where: { userId: user.id, active: true } }) >= MAX_ACTIVE) throw Errors.badRequest(`You can have up to ${MAX_ACTIVE} active alerts`);
  };
  await assertRoom(db); // before the price is asked for
  const [token] = await getTokensByIds([b.assetId]);
  if (!token) throw Errors.notFound("Asset");
  if (token.priceUsd == null || !(token.priceUsd > 0)) throw Errors.badRequest("No live price is available for this asset, so an alert cannot be set");
  const direction = directionFor(b.targetUsd, token.priceUsd);
  if (!direction) throw Errors.badRequest("Choose a target different from the current price");
  const data = { userId: user.id, assetId: token.id, symbol: (token.symbol || "?").slice(0, 24), direction, targetUsd: b.targetUsd, basePrice: token.priceUsd };
  const alert = await withUserLock(user.id, async (tx) => { await assertRoom(tx); return tx.priceAlert.create({ data }); });
  return ok({ alert });
});
