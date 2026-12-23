import { ok, parseJson, route, serialize, clientIp, Errors } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { announceNews, updateAnnouncement, updateAnnouncementSchema } from "@/lib/server/site-content";

/** Edits, publishes or archives an announcement. There is no delete: archiving hides it and keeps the history. */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { user } = await requirePermission("admin.settings.manage");
  const { id } = await params;
  const body = await parseJson(req, updateAnnouncementSchema);
  const r = await updateAnnouncement(id, body);
  if (!r) throw Errors.notFound("Announcement");
  const pick = (a: typeof r.after) => ({ title: a.title, body: a.body, topic: a.topic, category: a.category, stage: a.stage, state: a.state, sourceUrl: a.sourceUrl });
  await audit({ action: "admin.announcement.updated", category: "admin", severity: "warning", actorId: user.id, targetType: "Announcement", targetId: id, ip: clientIp(req), meta: { before: pick(r.before), after: pick(r.after) } });
  if (!r.before.publishedAt) await announceNews(r.after);
  return ok(serialize({ announcement: r.after }));
});
