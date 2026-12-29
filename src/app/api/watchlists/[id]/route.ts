import { ok, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user } = await requireUser();
  const { id } = await params;
  const list = await db.watchlist.findFirst({ where: { id, userId: user.id } });
  if (!list) throw Errors.notFound("Watchlist");
  if (list.name === "Favorites") throw Errors.badRequest("The Favorites list cannot be deleted");
  await db.watchlist.delete({ where: { id } });
  return ok({ deleted: true });
});
