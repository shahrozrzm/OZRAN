import { ok, parseJson, route, serialize, clientIp } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { announceNews, createAnnouncement, createAnnouncementSchema } from "@/lib/server/site-content";

export const GET = route(async () => {
  await requirePermission("admin.access");
  return ok(serialize({ announcements: await db.announcement.findMany({ orderBy: { createdAt: "desc" }, take: 100 }) }));
});

export const POST = route(async (req) => {
  const { user } = await requirePermission("admin.settings.manage");
  const body = await parseJson(req, createAnnouncementSchema);
  const row = await createAnnouncement(body, user.id);
  await audit({ action: "admin.announcement.created", category: "admin", severity: "warning", actorId: user.id, targetType: "Announcement", targetId: row.id, ip: clientIp(req), meta: { title: row.title, topic: row.topic, state: row.state } });
  await announceNews(row);
  return ok(serialize({ announcement: row }), { status: 201 });
});
