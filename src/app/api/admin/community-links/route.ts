import { ok, parseJson, route, clientIp } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { extraLinks, extraLinksSchema, saveExtraLinks } from "@/lib/server/site-content";

export const GET = route(async () => {
  await requirePermission("admin.access");
  return ok({ links: await extraLinks() });
});

/** Replaces the extra community links. The main official links are part of the code and cannot be changed here. */
export const PUT = route(async (req) => {
  const { user } = await requirePermission("admin.settings.manage");
  const links = await parseJson(req, extraLinksSchema);
  const before = await extraLinks();
  await saveExtraLinks(links, user.id);
  await audit({ action: "admin.community_links.updated", category: "config", severity: "warning", actorId: user.id, targetType: "SystemSetting", targetId: "community-links", ip: clientIp(req), meta: { before, after: links } });
  return ok({ links });
});
