import { clientIp, ok, parseJson, route, serialize } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { changeRoadmap, roadmapChanges, roadmapChangeSchema } from "@/lib/server/roadmap";
import { notifyNews } from "@/lib/server/news";

export const GET = route(async () => {
  await requirePermission("admin.access");
  return ok({ changes: await roadmapChanges() });
});

/** Changes an item's status. There is no edit or delete: a mistake is corrected with another change, so the history stays true. */
export const POST = route(async (req) => {
  const { user } = await requirePermission("admin.settings.manage");
  const row = await changeRoadmap(await parseJson(req, roadmapChangeSchema), user.id);
  await audit({ action: "admin.roadmap.changed", category: "admin", severity: "warning", actorId: user.id, targetType: "RoadmapItem", targetId: row.itemKey, ip: clientIp(req), meta: { from: row.fromStatus, to: row.toStatus, note: row.note, evidenceUrl: row.evidenceUrl } });
  await notifyNews({ key: "roadmapChanged", href: `/roadmap#${row.itemKey}`, data: { item: row.itemKey, roadmapStatus: row.toStatus } });
  return ok(serialize({ change: row }), { status: 201 });
});
