import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { csvResponse } from "@/lib/server/csv";

export const GET = route(async (req) => {
  const { user } = await requirePermission("admin.audit.view");
  const q = parseQuery(req, z.object({
    category: z.enum(["auth", "admin", "config", "security", "tx", "user"]).optional(),
    severity: z.enum(["info", "warning", "critical"]).optional(),
    actor: z.string().max(40).optional(), action: z.string().max(64).optional(),
    from: z.coerce.date().optional(), to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).max(2000).default(1), format: z.enum(["json", "csv"]).default("json"),
  }));
  const where = {
    ...(q.category ? { category: q.category } : {}), ...(q.severity ? { severity: q.severity } : {}),
    ...(q.actor ? { actorId: q.actor } : {}), ...(q.action ? { action: { contains: q.action } } : {}),
    ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
  };
  if (q.format === "csv") {
    const items = await db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: 50_000 });
    await audit({ action: "admin.audit.exported", category: "admin", actorId: user.id, meta: { rows: items.length, filter: serialize(q) } });
    return csvResponse("ozran-audit.csv", ["created_at", "category", "severity", "action", "actor_id", "target_type", "target_id", "ip", "meta"],
      items.map((a) => [a.createdAt, a.category, a.severity, a.action, a.actorId, a.targetType, a.targetId, a.ipAddress, a.meta ? JSON.stringify(a.meta) : ""]));
  }
  const [items, total] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: 50, skip: (q.page - 1) * 50, include: { actor: { select: { id: true, profile: { select: { displayName: true } } } } } }),
    db.auditLog.count({ where }),
  ]);
  return ok(serialize({ items, total, page: q.page, pageSize: 50 }));
});
