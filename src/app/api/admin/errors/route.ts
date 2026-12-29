import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";

export const GET = route(async (req) => {
  await requirePermission("admin.audit.view");
  const q = parseQuery(req, z.object({ status: z.enum(["open", "resolved"]).default("open"), page: z.coerce.number().int().min(1).max(1000).default(1) }));
  const where = q.status === "open" ? { resolvedAt: null } : { resolvedAt: { not: null } };
  const [items, total, open24h] = await Promise.all([
    db.errorEvent.findMany({ where, orderBy: { lastSeen: "desc" }, take: 30, skip: (q.page - 1) * 30 }),
    db.errorEvent.count({ where }),
    db.errorEvent.count({ where: { resolvedAt: null, lastSeen: { gte: new Date(Date.now() - 86_400_000) } } }),
  ]);
  return ok(serialize({ items, total, page: q.page, pageSize: 30, open24h }));
});
