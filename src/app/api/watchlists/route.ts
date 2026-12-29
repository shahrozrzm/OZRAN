import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { withUserLock } from "@/lib/server/user-lock";
import { requireUser } from "@/lib/server/session";
import { zText } from "@/lib/server/validators";

export const GET = route(async () => {
  const { user } = await requireUser();
  let lists = await db.watchlist.findMany({ where: { userId: user.id }, include: { items: { orderBy: { createdAt: "desc" } } }, orderBy: { createdAt: "asc" } });
  if (!lists.some((l) => l.name === "Favorites")) {
    await db.watchlist.createMany({ data: [{ userId: user.id, name: "Favorites" }], skipDuplicates: true });
    lists = await db.watchlist.findMany({ where: { userId: user.id }, include: { items: { orderBy: { createdAt: "desc" } } }, orderBy: { createdAt: "asc" } });
  }
  return ok({ lists });
});

export const POST = route(async (req) => {
  const { user } = await requireUser();
  const { name } = await parseJson(req, z.object({ name: zText(48).pipe(z.string().min(1)) }));
  const list = await withUserLock(user.id, async (tx) => {
    if ((await tx.watchlist.count({ where: { userId: user.id } })) >= 20) throw Errors.badRequest("Watchlist limit reached (20)");
    const exists = await tx.watchlist.findUnique({ where: { userId_name: { userId: user.id, name } } });
    if (exists) throw Errors.conflict("A watchlist with this name exists");
    return tx.watchlist.create({ data: { userId: user.id, name } });
  });
  return ok({ list }, { status: 201 });
});
