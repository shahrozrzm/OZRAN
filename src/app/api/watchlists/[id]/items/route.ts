import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { withUserLock } from "@/lib/server/user-lock";
import { onceMore } from "@/lib/server/db-errors";
import { requireUser } from "@/lib/server/session";
import { zAssetId } from "@/lib/server/validators";

async function ownList(userId: string, id: string) {
  const list = id === "favorites"
    ? await onceMore(() => db.watchlist.upsert({ where: { userId_name: { userId, name: "Favorites" } }, update: {}, create: { userId, name: "Favorites" } }))
    : await db.watchlist.findFirst({ where: { id, userId } });
  if (!list) throw Errors.notFound("Watchlist");
  return list;
}

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireUser();
  const list = await ownList(user.id, (await params).id);
  const { assetId } = await parseJson(req, z.object({ assetId: zAssetId }));
  await withUserLock(user.id, async (tx) => {
    if ((await tx.watchlistItem.count({ where: { watchlistId: list.id } })) >= 200) throw Errors.badRequest("Watchlist is full (200)");
    await tx.watchlistItem.createMany({ data: [{ watchlistId: list.id, assetId }], skipDuplicates: true });
  });
  return ok({ added: true });
});

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requireUser();
  const list = await ownList(user.id, (await params).id);
  const assetId = zAssetId.parse(req.nextUrl.searchParams.get("assetId"));
  await db.watchlistItem.deleteMany({ where: { watchlistId: list.id, assetId } });
  return ok({ removed: true });
});
