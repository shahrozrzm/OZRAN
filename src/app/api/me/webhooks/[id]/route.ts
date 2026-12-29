import { z } from "zod";
import { ok, parseJson, route, serialize, clientIp, decodeSegment } from "@/lib/server/api";
import { requireActiveUser, requireUser } from "@/lib/server/session";
import { limitAccountWrites } from "@/lib/server/write-limits";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { SUBSCRIBABLE_EVENTS, assertWebhookUrl } from "@/lib/server/webhooks";
import { endpointView, ownEndpoint } from "@/lib/server/webhook-routes";

type Ctx = { params: Promise<{ id: string }> };

/** Changes the URL, description, events, or switches the endpoint on/off (switching on clears the failure streak). */
export const PATCH = route(async (req, { params }: Ctx) => {
  const { user } = await requireActiveUser();
  await limitAccountWrites(user.id);
  const ep = await ownEndpoint(user.id, decodeSegment((await params).id));
  const body = await parseJson(req, z.object({
    url: z.string().trim().max(500).optional(),
    description: z.string().trim().max(120).nullable().optional(),
    events: z.array(z.enum(SUBSCRIBABLE_EVENTS)).min(1).max(SUBSCRIBABLE_EVENTS.length).optional(),
    active: z.boolean().optional(),
  }));
  if (body.url) assertWebhookUrl(body.url);
  const updated = await db.webhookEndpoint.update({
    where: { id: ep.id },
    data: {
      url: body.url, description: body.description === undefined ? undefined : body.description || null,
      events: body.events ? [...new Set(body.events)] : undefined, active: body.active,
      ...(body.active === true && { failureStreak: 0, disabledReason: null }),
    },
    select: endpointView,
  });
  await audit({ action: "user.webhook.updated", category: "security", actorId: user.id, targetType: "WebhookEndpoint", targetId: ep.id, ip: clientIp(req), meta: { fields: Object.keys(body) } });
  return ok(serialize({ endpoint: updated }));
});

export const DELETE = route(async (req, { params }: Ctx) => {
  const { user } = await requireUser();
  const ep = await ownEndpoint(user.id, decodeSegment((await params).id));
  await db.webhookEndpoint.delete({ where: { id: ep.id } });
  await audit({ action: "user.webhook.deleted", category: "security", actorId: user.id, targetType: "WebhookEndpoint", targetId: ep.id, ip: clientIp(req) });
  return ok({ deleted: true });
});
