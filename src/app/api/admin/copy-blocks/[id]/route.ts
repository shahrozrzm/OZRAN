import { ok, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user } = await requirePermission("admin.settings.manage");
  const { id } = await params;
  const row = await db.copyBlock.findUnique({ where: { id } });
  if (!row) throw Errors.notFound("Block");
  await db.copyBlock.delete({ where: { id } });
  await audit({ action: "admin.copyBlock.removed", category: "config", severity: "warning", actorId: user.id, targetType: "CopyBlock", targetId: id, meta: { kind: row.kind, value: row.value, network: row.network } });
  return ok({ deleted: true });
});
