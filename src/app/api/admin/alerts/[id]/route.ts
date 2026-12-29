import { z } from "zod";
import { ok, parseJson, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";

/** Acknowledge (someone is on it), resolve, or reopen an alert. Every change is audit-logged. */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requirePermission("admin.audit.view");
  const { action, note } = await parseJson(req, z.object({ action: z.enum(["acknowledge", "resolve", "reopen"]), note: z.string().trim().max(300).optional() }));
  const id = (await params).id;
  const cur = await db.opsAlert.findUnique({ where: { id } });
  if (!cur) throw Errors.notFound("Alert");
  const now = new Date();
  const data = action === "acknowledge" ? { status: "acknowledged", acknowledgedAt: now, acknowledgedById: user.id }
    : action === "resolve" ? { status: "resolved", resolvedAt: now, resolvedById: user.id }
    : { status: "open", resolvedAt: null, resolvedById: null, acknowledgedAt: null, acknowledgedById: null };
  const row = await db.opsAlert.update({ where: { id }, data });
  await audit({ action: `admin.alert.${action}`, category: "admin", actorId: user.id, targetType: "OpsAlert", targetId: id, meta: { from: cur.status, note: note ?? null, title: cur.title } });
  return ok({ item: serialize(row) });
});
