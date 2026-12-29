import { z } from "zod";
import { ok, parseJson, route, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { assertSuperAdmin, requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { zText } from "@/lib/server/validators";

const PROTECTED = "Super Admin";

export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const ctx = await requirePermission("admin.roles.manage");
  const { user } = ctx;
  const { id } = await params;
  const b = await parseJson(req, z.object({ description: zText(200).optional(), permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length) }));
  const role = await db.adminRole.findUnique({ where: { id }, include: { permissions: true } });
  if (!role) throw Errors.notFound("Role");
  if (role.name === PROTECTED) throw Errors.forbidden("The Super Admin role always has every permission");
  const perms = [...new Set(["admin.access", ...b.permissions])];
  // Do not let an admin strip role management from their own role and lock themselves out.
  if (user.adminRoleId === id && !perms.includes("admin.roles.manage")) throw Errors.badRequest("You cannot remove role management from your own role");
  if (perms.includes("admin.roles.manage") !== role.permissions.some((p) => p.permission === "admin.roles.manage")) assertSuperAdmin(ctx, "grant or remove role management");
  await db.$transaction([
    db.adminPermission.deleteMany({ where: { roleId: id } }),
    db.adminPermission.createMany({ data: perms.map((permission) => ({ roleId: id, permission })) }),
    db.adminRole.update({ where: { id }, data: { description: b.description ?? role.description } }),
  ]);
  await audit({ action: "admin.role.updated", category: "admin", severity: "critical", actorId: user.id, targetType: "AdminRole", targetId: id, meta: { from: role.permissions.map((p) => p.permission), to: perms } });
  return ok({ updated: true });
});

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (_req, { params }) => {
  const { user } = await requirePermission("admin.roles.manage");
  const { id } = await params;
  const role = await db.adminRole.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
  if (!role) throw Errors.notFound("Role");
  if (role.name === PROTECTED) throw Errors.forbidden("The Super Admin role cannot be deleted");
  if (role._count.users > 0) throw Errors.badRequest("Reassign this role's users before deleting it");
  const { count } = await db.adminRole.deleteMany({ where: { id, users: { none: {} } } });
  if (!count) throw Errors.badRequest("Reassign this role's users before deleting it");
  await audit({ action: "admin.role.deleted", category: "admin", severity: "critical", actorId: user.id, targetType: "AdminRole", targetId: id, meta: { name: role.name } });
  return ok({ deleted: true });
});
