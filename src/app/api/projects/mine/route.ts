import { ok, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";

export const GET = route(async () => {
  const { user } = await requireUser();
  const items = await db.project.findMany({ where: { ownerId: user.id }, include: { launches: { orderBy: { startsAt: "desc" }, take: 1 } }, orderBy: { updatedAt: "desc" } });
  return ok(serialize({ items }));
});
