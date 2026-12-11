import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { channelsConfigured } from "@/lib/ops/alerts";

/** Ops alert history: open, acknowledged or resolved, newest first. */
export const GET = route(async (req) => {
  await requirePermission("admin.audit.view");
  const q = parseQuery(req, z.object({ status: z.enum(["open", "acknowledged", "resolved"]).default("open"), page: z.coerce.number().int().min(1).max(1000).default(1) }));
  const where = { status: q.status };
  const [items, total, critical] = await Promise.all([
    db.opsAlert.findMany({ where, orderBy: { lastSeen: "desc" }, take: 30, skip: (q.page - 1) * 30 }),
    db.opsAlert.count({ where }),
    db.opsAlert.count({ where: { status: "open", severity: "critical" } }),
  ]);
  return ok(serialize({ items, total, page: q.page, pageSize: 30, openCritical: critical, channels: channelsConfigured() }));
});
