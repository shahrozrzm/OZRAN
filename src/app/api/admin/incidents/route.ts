import { ok, parseJson, route, serialize, clientIp } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { createIncident, createIncidentSchema } from "@/lib/server/incidents";

export const GET = route(async () => {
  await requirePermission("admin.access");
  const incidents = await db.incident.findMany({ orderBy: { startedAt: "desc" }, take: 100, include: { updates: { orderBy: { createdAt: "asc" } } } });
  return ok(serialize({ incidents }));
});

/** Opens a public incident. Text is shown to everyone, so it must not contain secrets or personal data. */
export const POST = route(async (req) => {
  const { user } = await requirePermission("admin.settings.manage");
  const body = await parseJson(req, createIncidentSchema);
  const incident = await createIncident(body, user.id);
  await audit({ action: "admin.incident.created", category: "admin", severity: body.severity === "critical" ? "critical" : "warning", actorId: user.id, targetType: "Incident", targetId: incident.id, ip: clientIp(req), meta: { title: body.title, severity: body.severity, status: body.status, components: body.components } });
  return ok(serialize({ incident }), { status: 201 });
});
