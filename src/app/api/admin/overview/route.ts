import { ok, route, serialize } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { requirePermission } from "@/lib/server/session";

/** Platform-wide counts. Fee revenue counts only platform fees verified on-chain at token creation — never user funds. */
export const GET = route(async () => {
  const { permissions } = await requirePermission("admin.access");
  const since = new Date(Date.now() - 7 * 86400_000);
  const [users, newUsers, activeSessions, restricted, pending, approved, tokens, txByKind, feeRows, failedLogins] = await Promise.all([
    db.user.count({ where: { status: { not: "DELETED" } } }),
    db.user.count({ where: { createdAt: { gte: since } } }),
    db.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
    db.user.count({ where: { status: { in: ["RESTRICTED", "SUSPENDED"] } } }),
    db.project.count({ where: { status: "PENDING_REVIEW" } }),
    db.project.count({ where: { status: "APPROVED" } }),
    db.token.groupBy({ by: ["network"], _count: true }),
    db.transaction.groupBy({ by: ["kind", "status"], _count: true, where: { createdAt: { gte: since } } }),
    db.$queryRaw<{ network: string; lamports: string | null; n: bigint }[]>`
      select network::text as network, sum((meta->>'platformFeeLamports')::numeric)::text as lamports, count(*) as n
      from "Transaction" where kind = 'token_create' and status = 'CONFIRMED' and (meta->>'platformFeeLamports')::numeric > 0 group by network`,
    db.loginEvent.count({ where: { success: false, createdAt: { gte: since } } }),
  ]);
  return ok(serialize({
    users: { total: users, new7d: newUsers, activeSessions, restricted },
    projects: { pending, approved },
    tokens: Object.fromEntries(tokens.map((t) => [t.network, t._count])),
    transactions7d: txByKind.map((r) => ({ kind: r.kind, status: r.status, count: r._count })),
    feeRevenue: permissions.includes("admin.reports.view") || permissions.includes("admin.fees.view") ? feeRows.map((r) => ({ network: r.network, lamports: r.lamports ?? "0", count: Number(r.n) })) : null,
    security: { failedLogins7d: failedLogins },
  }));
});
