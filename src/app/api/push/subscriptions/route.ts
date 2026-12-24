import { z } from "zod";
import { ok, parseJson, route, clientIp, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { db } from "@/lib/server/db";
import { onceMore } from "@/lib/server/db-errors";
import { requireUser } from "@/lib/server/session";
import { isAllowedPushEndpoint } from "@/lib/push/vapid";

const MAX_DEVICES = 10;
const zEndpoint = z.string().max(1000).refine(isAllowedPushEndpoint, "Unsupported push service");
const zKey = z.string().regex(/^[A-Za-z0-9_-]{16,200}$/);

/** Subscribe this device to push notifications. The endpoint must belong to a known browser push service. */
export const POST = route(async (req) => {
  const { user } = await requireUser();
  await enforceRateLimit(`push-sub:${clientIp(req)}`, 20, 60_000);
  const b = await parseJson(req, z.object({ endpoint: zEndpoint, keys: z.object({ p256dh: zKey, auth: zKey }) }));
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 200) || null;
  await onceMore(() => db.pushSubscription.upsert({
    where: { endpoint: b.endpoint },
    update: { userId: user.id, p256dh: b.keys.p256dh, auth: b.keys.auth, userAgent: ua },
    create: { userId: user.id, endpoint: b.endpoint, p256dh: b.keys.p256dh, auth: b.keys.auth, userAgent: ua },
  }));
  const extra = await db.pushSubscription.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, skip: MAX_DEVICES, select: { id: true } });
  if (extra.length) await db.pushSubscription.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
  return ok({ subscribed: true, devices: await db.pushSubscription.count({ where: { userId: user.id } }) }, { status: 201 });
});

/** Unsubscribe a device (only the signed-in user's own). */
export const DELETE = route(async (req) => {
  const { user } = await requireUser();
  const b = await parseJson(req, z.object({ endpoint: z.string().max(1000) }));
  const r = await db.pushSubscription.deleteMany({ where: { userId: user.id, endpoint: b.endpoint } });
  if (!r.count) throw Errors.notFound();
  return ok({ subscribed: false });
});

export const GET = route(async () => {
  const { user } = await requireUser();
  return ok({ devices: await db.pushSubscription.count({ where: { userId: user.id } }) });
});
