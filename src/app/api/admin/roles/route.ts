import { z } from "zod";
import { ok, parseJson, route, serialize, Errors } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { assertSuperAdmin, ensureRole, requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { DEFAULT_ROLES, PERMISSIONS, ROLE_PRESETS } from "@/lib/auth/permissions";
import { zText } from "@/lib/server/validators";

export const GET = route(async () => {
  await requirePermission("admin.users.view");
  for (const name of Object.keys(DEFAULT_ROLES)) await ensureRole(name);
  const roles = await db.adminRole.findMany({ include: { permissions: { select: { permission: true } }, _count: { select: { users: true } } }, orderBy: { createdAt: "asc" } });
  return ok(serialize({ roles: roles.map((r) => ({ ...r, permissions: r.permissions.map((p) => p.permission) })), allPermissions: PERMISSIONS, builtIn: Object.keys(DEFAULT_ROLES), presets: ROLE_PRESETS }));
});

export const POST = route(async (req) => {
  const ctx = await requirePermission("admin.roles.manage");
  const { user } = ctx;
  const b = await parseJson(req, z.object({ name: zText(40).pipe(z.string().min(2)), description: zText(200).optional(), permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length) }));
  if (await db.adminRole.findUnique({ where: { name: b.name } })) throw Errors.conflict("A role with this name exists");
  const perms = [...new Set(["admin.access", ...b.permissions])];
  if (perms.includes("admin.roles.manage")) assertSuperAdmin(ctx, "grant role management");
  const role = await db.adminRole.create({ data: { name: b.name, description: b.description, permissions: { create: perms.map((permission) => ({ permission })) } } });
  await audit({ action: "admin.role.created", category: "admin", severity: "critical", actorId: user.id, targetType: "AdminRole", targetId: role.id, meta: { name: b.name, permissions: perms } });
  return ok({ role: serialize(role) }, { status: 201 });
});
