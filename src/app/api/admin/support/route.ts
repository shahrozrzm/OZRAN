import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { STATUSES } from "@/lib/support/tickets";

const RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2 };

/** Staff queue: tickets by status, most recently active first; within a page, urgent and high come first. */
export const GET = route(async (req) => {
  await requirePermission("admin.users.view");
  const q = parseQuery(req, z.object({ status: z.enum(STATUSES).default("open"), page: z.coerce.number().int().min(1).max(1000).default(1) }));
  const where = { status: q.status };
  const [items, total, counts] = await Promise.all([
    db.supportTicket.findMany({ where, orderBy: { lastMessageAt: "desc" }, take: 30, skip: (q.page - 1) * 30, select: { id: true, number: true, subject: true, category: true, status: true, priority: true, lastMessageAt: true, createdAt: true, userId: true } }),
    db.supportTicket.count({ where }),
    db.supportTicket.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  items.sort((a, b) => (RANK[a.priority] ?? 3) - (RANK[b.priority] ?? 3));
  return ok(serialize({ items, total, page: q.page, pageSize: 30, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) }));
});
