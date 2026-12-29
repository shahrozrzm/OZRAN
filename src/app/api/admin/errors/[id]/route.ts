import { z } from "zod";
import { Errors, ok, parseJson, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";

/** Mark an error resolved (it reopens automatically if it happens again) or reopen it. */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requirePermission("admin.audit.view");
  const { resolved } = await parseJson(req, z.object({ resolved: z.boolean() }));
  const id = (await params).id;
  const found = await db.errorEvent.findUnique({ where: { id }, select: { id: true } });
  if (!found) throw Errors.notFound("Error event");
  const row = await db.errorEvent.update({ where: { id }, data: { resolvedAt: resolved ? new Date() : null } });
  await audit({ action: resolved ? "admin.error.resolved" : "admin.error.reopened", category: "admin", actorId: user.id, targetType: "ErrorEvent", targetId: id });
  return ok({ item: serialize(row) });
});
