import { ok, route } from "@/lib/server/api";
import { requirePermission } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { channelsConfigured, sendOps } from "@/lib/ops/alerts";
import { audit } from "@/lib/server/audit";

/** Sends a test message to the configured channels (Telegram, admin email). */
export const POST = route(async () => {
  const { user } = await requirePermission("admin.settings.manage");
  await enforceRateLimit(`ops-test:${user.id}`, 3, 10 * 60_000);
  const sent = await sendOps(`🔵 OZRAN INFO · test\nTest alert sent from the admin panel.\nat: ${new Date().toISOString()}`);
  await audit({ action: "admin.alert.test", category: "admin", actorId: user.id, meta: { sent } });
  return ok({ sent, channels: channelsConfigured() });
});
