import { z } from "zod";
import { ok, parseJson, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { SUPER_ADMIN, assertSuperAdmin, requirePermission, requireUser } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { PAYMENT, receiptsOf } from "@/lib/server/fee-receipts";
import { zText } from "@/lib/server/validators";

export const GET = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  await requirePermission("admin.users.view");
  const { id } = await params;
  const user = await db.user.findUnique({
    where: { id },
    select: {
      id: true, email: true, username: true, status: true, createdAt: true, lastLoginAt: true,
      adminRole: { select: { id: true, name: true } }, profile: true,
      wallets: { select: { address: true, label: true, createdAt: true } },
      loginEvents: { orderBy: { createdAt: "desc" }, take: 20, select: { method: true, success: true, reason: true, newDevice: true, createdAt: true } },
      sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true, method: true, userAgent: true, createdAt: true, lastSeenAt: true } },
      _count: { select: { tokens: true, projects: true, trades: true, transactions: true } },
    },
  });
  if (!user) throw Errors.notFound("User");
  const paid = await receiptsOf(id);
  const [factor, payments, totals] = await Promise.all([
    db.adminSecondFactor.findUnique({ where: { userId: id }, select: { confirmedAt: true } }),
    db.feeReceipt.findMany({ where: paid, orderBy: { paidAt: "desc" }, take: 10, select: PAYMENT }),
    db.feeReceipt.groupBy({ by: ["network"], where: paid, _sum: { lamports: true }, _count: { _all: true } }),
  ]);
  return ok(serialize({
    user: { ...user, secondFactor: !!factor?.confirmedAt }, payments,
    paid: totals.map((t) => ({ network: t.network, lamports: t._sum.lamports ?? 0n, count: t._count._all })),
  }));
});

const SUPER_ACCESS = "grant, remove or restrict Super Admin access";

/** Change account status or admin role. Status needs users.manage; role needs roles.manage. Admins cannot change themselves. */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { id } = await params;
  // Authenticate and check for at least one of the two permissions before reading the body, so callers without
  // access get 401/403 rather than validation details. The exact permission is re-checked below.
  const gate = await requireUser();
  if (!gate.permissions.includes("admin.users.manage") && !gate.permissions.includes("admin.roles.manage")) await requirePermission("admin.users.manage");
  const b = await parseJson(req, z.object({ status: z.enum(["ACTIVE", "RESTRICTED", "SUSPENDED"]).optional(), roleId: z.string().max(40).nullable().optional(), reason: zText(500).optional() }).refine((v) => v.status !== undefined || v.roleId !== undefined, "Nothing to change"));
  const ctx = await requirePermission(b.roleId !== undefined ? "admin.roles.manage" : "admin.users.manage");
  if (b.status !== undefined && b.roleId !== undefined) await requirePermission("admin.users.manage");
  if (id === ctx.user.id) throw Errors.forbidden("You cannot change your own status or role");
  const target = await db.user.findUnique({ where: { id }, include: { adminRole: { include: { permissions: true } } } });
  if (!target || target.status === "DELETED") throw Errors.notFound("User");
  // Only someone who can manage roles may restrict another admin (prevents moderators locking out super admins).
  if (target.adminRoleId && b.status && b.status !== "ACTIVE" && !ctx.permissions.includes("admin.roles.manage")) throw Errors.forbidden("Only role managers can restrict administrators");
  const newRole = b.roleId ? await db.adminRole.findUnique({ where: { id: b.roleId } }) : null;
  if (b.roleId && !newRole) throw Errors.badRequest("Unknown role");
  const roleChanges = b.roleId !== undefined && b.roleId !== target.adminRoleId;
  const superAccess = (target.adminRole?.name === SUPER_ADMIN && (roleChanges || (b.status && b.status !== "ACTIVE"))) || (roleChanges && newRole?.name === SUPER_ADMIN);
  if (superAccess) assertSuperAdmin(ctx, SUPER_ACCESS);
  const updated = await db.$transaction(async (tx) => {
    if (superAccess) {
      // One such change at a time, and only by someone who still is Super Admin: two who remove each other in the same
      // instant would else leave none (BUG-046).
      await tx.$queryRaw`SELECT 1 FROM "AdminRole" WHERE "name" = ${SUPER_ADMIN} FOR NO KEY UPDATE`;
      assertSuperAdmin({ user: (await tx.user.findFirst({ where: { id: ctx.user.id, status: "ACTIVE" }, select: { adminRole: { select: { name: true } } } })) ?? {} }, SUPER_ACCESS);
    }
    const u = await tx.user.update({ where: { id }, data: { ...(b.status ? { status: b.status } : {}), ...(b.roleId !== undefined ? { adminRoleId: b.roleId } : {}) }, select: { id: true, status: true, adminRoleId: true } });
    if (b.status === "SUSPENDED") await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    return u;
  });
  if (b.status && b.status !== target.status) {
    await audit({ action: "admin.user.status", category: "admin", severity: b.status === "ACTIVE" ? "info" : "warning", actorId: ctx.user.id, targetType: "User", targetId: id, meta: { from: target.status, to: b.status, reason: b.reason ?? null } });
    if (b.status !== "SUSPENDED") await notify(id, "ACCOUNT_UPDATE", { title: "notifications.accountStatus.title", body: "notifications.accountStatus.body", data: { status: b.status.toLowerCase() } });
  }
  if (b.roleId !== undefined && b.roleId !== target.adminRoleId) {
    await audit({ action: "admin.user.role", category: "admin", severity: "critical", actorId: ctx.user.id, targetType: "User", targetId: id, meta: { from: target.adminRoleId, to: b.roleId } });
  }
  return ok({ user: serialize(updated) });
});
