import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";

export const GET = route(async (req) => {
  await requirePermission("admin.projects.view");
  const q = parseQuery(req, z.object({ status: z.enum(["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED", "SUSPENDED"]).default("PENDING_REVIEW"), page: z.coerce.number().int().min(1).max(500).default(1) }));
  const [items, total, counts] = await Promise.all([
    db.project.findMany({ where: { status: q.status }, orderBy: { updatedAt: q.status === "PENDING_REVIEW" ? "asc" : "desc" }, take: 25, skip: (q.page - 1) * 25, include: { owner: { select: { id: true, profile: { select: { displayName: true } }, wallets: { select: { address: true }, take: 1 } } }, launches: { take: 1, orderBy: { startsAt: "desc" } } } }),
    db.project.count({ where: { status: q.status } }),
    db.project.groupBy({ by: ["status"], _count: true }),
  ]);
  return ok(serialize({ items, total, page: q.page, counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) }));
});
