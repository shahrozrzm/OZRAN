import { ok, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";

/** Every change to the fee schedule (who, when, before → after), straight from the audit log. */
export const GET = route(async () => {
  await requirePermission("admin.fees.view");
  const items = await db.auditLog.findMany({
    where: { action: "admin.fee.updated" }, orderBy: { createdAt: "desc" }, take: 100,
    include: { actor: { select: { id: true, profile: { select: { displayName: true } } } } },
  });
  return ok(serialize({ items: items.map((a) => ({ id: a.id, at: a.createdAt, key: a.targetId, actor: a.actor?.profile?.displayName ?? a.actorId, meta: a.meta })) }));
});
