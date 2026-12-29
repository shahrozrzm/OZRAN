import { ok, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user } = await requirePermission("admin.settings.manage");
  const { id } = await params;
  const row = await db.copyBlock.findUnique({ where: { id } });
  if (!row) throw Errors.notFound("Block");
  // Two admins removing the same row at once: the second one gets "not found", not an error.
  if ((await db.copyBlock.deleteMany({ where: { id } })).count === 0) throw Errors.notFound("Block");
  await audit({ action: "admin.copyBlock.removed", category: "config", severity: "warning", actorId: user.id, targetType: "CopyBlock", targetId: id, meta: { kind: row.kind, value: row.value, network: row.network } });
  return ok({ deleted: true });
});
