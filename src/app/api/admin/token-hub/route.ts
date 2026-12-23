import { clientIp, ok, parseJson, route } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { hubSettings, hubSettingsSchema, saveHubSettings } from "@/lib/server/site-content";

export const GET = route(async () => {
  await requirePermission("admin.access");
  return ok(await hubSettings());
});

export const PUT = route(async (req) => {
  const { user } = await requirePermission("admin.settings.manage");
  const { before, after } = await saveHubSettings(await parseJson(req, hubSettingsSchema), user.id);
  await audit({ action: "admin.token_hub.updated", category: "admin", severity: "warning", actorId: user.id, targetType: "SystemSetting", targetId: "token-hub", ip: clientIp(req), meta: { before, after } });
  return ok(after);
});
