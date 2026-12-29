import { z } from "zod";
import { ok, parseJson, parseQuery, route } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { checkPriceAlertsForUser } from "@/lib/alerts/check";

const Q = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), unread: z.enum(["true", "false"]).optional(), before: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date").optional() });

export const GET = route(async (req) => {
  const { user } = await requireUser();
  const q = parseQuery(req, Q);
  // Price alerts fire while the app is open too (throttled), not only on the 5-minute schedule.
  await checkPriceAlertsForUser(user.id);
  const [items, unread] = await Promise.all([
    db.notification.findMany({
      where: { userId: user.id, ...(q.unread === "true" ? { readAt: null } : {}), ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}) },
      orderBy: { createdAt: "desc" },
      take: q.limit,
    }),
    db.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);
  return ok({ items, unread });
});

export const PATCH = route(async (req) => {
  const { user } = await requireUser();
  const body = await parseJson(req, z.object({ ids: z.array(z.string()).max(100).optional(), all: z.boolean().optional() }));
  const where = body.all ? { userId: user.id, readAt: null } : { userId: user.id, id: { in: body.ids ?? [] } };
  const r = await db.notification.updateMany({ where, data: { readAt: new Date() } });
  return ok({ updated: r.count });
});
