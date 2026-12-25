import { z } from "zod";
import { ok, parseJson, route, serialize, clientIp, Errors } from "@/lib/server/api";
import { requireActiveUser, requireUser } from "@/lib/server/session";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { withUserLock } from "@/lib/server/user-lock";
import { MAX_ENDPOINTS, SUBSCRIBABLE_EVENTS, assertWebhookUrl, webhookSecret } from "@/lib/server/webhooks";
import { endpointView } from "@/lib/server/webhook-routes";

export const GET = route(async () => {
  const { user } = await requireUser();
  const endpoints = await db.webhookEndpoint.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, select: endpointView });
  return ok(serialize({ endpoints, events: SUBSCRIBABLE_EVENTS, max: MAX_ENDPOINTS }));
});

/** Adds an endpoint. The signing secret is returned only in this response (and after a rotation). */
export const POST = route(async (req) => {
  const { user } = await requireActiveUser();
  await enforceRateLimit(`webhook-create:${user.id}`, 10, 3_600_000);
  const body = await parseJson(req, z.object({
    url: z.string().trim().max(500),
    description: z.string().trim().max(120).optional(),
    events: z.array(z.enum(SUBSCRIBABLE_EVENTS)).min(1).max(SUBSCRIBABLE_EVENTS.length),
  }));
  assertWebhookUrl(body.url);
  const ep = await withUserLock(user.id, async (tx) => {
    if ((await tx.webhookEndpoint.count({ where: { userId: user.id } })) >= MAX_ENDPOINTS) throw Errors.badRequest(`At most ${MAX_ENDPOINTS} endpoints`);
    return tx.webhookEndpoint.create({ data: { userId: user.id, url: body.url, description: body.description || null, events: [...new Set(body.events)] }, select: { ...endpointView, secretVersion: true } });
  });
  await audit({ action: "user.webhook.created", category: "security", actorId: user.id, targetType: "WebhookEndpoint", targetId: ep.id, ip: clientIp(req), meta: { host: new URL(ep.url).host, events: ep.events } });
  const { secretVersion, ...view } = ep;
  return ok(serialize({ endpoint: view, secret: webhookSecret(ep.id, secretVersion) }), { status: 201 });
});
