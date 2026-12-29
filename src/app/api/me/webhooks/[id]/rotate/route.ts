import { ok, route, clientIp, decodeSegment } from "@/lib/server/api";
import { requireActiveUser } from "@/lib/server/session";
import { limitAccountWrites } from "@/lib/server/write-limits";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { webhookSecret } from "@/lib/server/webhooks";
import { ownEndpoint } from "@/lib/server/webhook-routes";

/** Replaces the signing secret. The old one stops working immediately; the new one is shown once. */
export const POST = route(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { user } = await requireActiveUser();
  await limitAccountWrites(user.id);
  const ep = await ownEndpoint(user.id, decodeSegment((await params).id));
  const { secretVersion } = await db.webhookEndpoint.update({ where: { id: ep.id }, data: { secretVersion: { increment: 1 } }, select: { secretVersion: true } });
  await audit({ action: "user.webhook.secret_rotated", category: "security", actorId: user.id, targetType: "WebhookEndpoint", targetId: ep.id, ip: clientIp(req) });
  return ok({ secret: webhookSecret(ep.id, secretVersion) });
});
