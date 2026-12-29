import { ok, parseJson, route, serialize, clientIp, decodeSegment, Errors } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { addIncidentUpdate, incidentUpdateSchema } from "@/lib/server/incidents";

/** Adds a timeline entry to an incident and sets its status (resolving stamps the time; reopening clears it). */
export const POST = route(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { user } = await requirePermission("admin.settings.manage");
  const id = decodeSegment((await params).id);
  const body = await parseJson(req, incidentUpdateSchema);
  const incident = await addIncidentUpdate(id, body, user.id);
  if (!incident) throw Errors.notFound("Incident");
  await audit({ action: "admin.incident.updated", category: "admin", severity: "warning", actorId: user.id, targetType: "Incident", targetId: id, ip: clientIp(req), meta: { status: body.status } });
  return ok(serialize({ incident }));
});
