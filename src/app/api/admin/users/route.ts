import { z } from "zod";
import { ok, parseQuery, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";
import { csvResponse } from "@/lib/server/csv";
import { audit } from "@/lib/server/audit";
import { maskEmail } from "@/lib/errors/scrub";

export const GET = route(async (req) => {
  const { user } = await requirePermission("admin.users.view");
  const q = parseQuery(req, z.object({ q: z.string().trim().max(64).optional(), status: z.enum(["ACTIVE", "RESTRICTED", "SUSPENDED", "DELETED"]).optional(), admins: z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1").optional(), page: z.coerce.number().int().min(1).max(1000).default(1), format: z.enum(["json", "csv"]).default("json") }));
  const where = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.admins ? { adminRoleId: { not: null } } : {}),
    ...(q.q ? { OR: [
      { email: { contains: q.q, mode: "insensitive" as const } },
      { username: { contains: q.q, mode: "insensitive" as const } },
      { id: q.q },
      { wallets: { some: { address: q.q } } },
      { profile: { displayName: { contains: q.q, mode: "insensitive" as const } } },
    ] } : {}),
  };
  const take = q.format === "csv" ? 10_000 : 25;
  const [items, total] = await Promise.all([
    db.user.findMany({
      where, take, skip: q.format === "csv" ? 0 : (q.page - 1) * take, orderBy: { createdAt: "desc" },
      select: { id: true, email: true, username: true, status: true, createdAt: true, lastLoginAt: true, adminRole: { select: { id: true, name: true } }, profile: { select: { displayName: true } }, wallets: { select: { address: true } }, _count: { select: { tokens: true, projects: true, trades: true } } },
    }),
    db.user.count({ where }),
  ]);
  if (q.format === "csv") {
    // A bulk export of personal data (emails, wallets) is recorded like every other admin action.
    await audit({ action: "admin.users.export", category: "admin", actorId: user.id, meta: { rows: items.length, status: q.status ?? null, admins: q.admins ?? null, q: q.q ? maskEmail(q.q) : null } });
    return csvResponse("ozran-users.csv", ["id", "created_at", "last_login_at", "status", "role", "display_name", "email", "wallets", "tokens", "projects", "trades"],
    items.map((u) => [u.id, u.createdAt, u.lastLoginAt, u.status, u.adminRole?.name, u.profile?.displayName, u.email, u.wallets.map((w) => w.address).join(" "), u._count.tokens, u._count.projects, u._count.trades]));
  }
  return ok(serialize({ items, total, page: q.page, pageSize: take }));
});
