/**
 * Admin role boundaries against a real database: holders of admin.roles.manage who are not Super Admin cannot make
 * anyone (themselves included) Super Admin, demote or restrict a Super Admin, or hand out role management. The Super
 * Admin role is kept complete when permissions are added.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ ctx: null as null | { user: { id: string; adminRoleId: string | null; adminRole: { name: string } | null }; permissions: string[] } }));
vi.mock("@/lib/server/session", async (orig) => {
  const actual = await orig<typeof import("@/lib/server/session")>();
  const requireUser = vi.fn(async () => { if (!who.ctx) throw new Error("no session"); return who.ctx; });
  return {
    ...actual,
    getSession: vi.fn(async () => who.ctx),
    requireUser,
    requirePermission: vi.fn(async (p: string) => {
      const c = await requireUser();
      if (!c.permissions.includes(p)) { const { Errors } = await import("@/lib/server/api"); throw Errors.forbidden(); }
      return c;
    }),
  };
});
vi.mock("@/lib/server/notify", () => ({ notify: vi.fn(async () => {}), broadcast: vi.fn(async () => {}) }));

describe.skipIf(!url)("admin role boundaries (real database)", async () => {
  const { db } = await import("@/lib/server/db");
  const { ensureRole, SUPER_ADMIN } = await import("@/lib/server/session");
  const users = await import("@/app/api/admin/users/[id]/route");
  const roles = await import("@/app/api/admin/roles/route");
  const role = await import("@/app/api/admin/roles/[id]/route");
  const tag = Date.now();
  const superRole = await ensureRole(SUPER_ADMIN);
  const managerRole = await db.adminRole.create({ data: { name: `rm-${tag}`, permissions: { create: ["admin.access", "admin.roles.manage", "admin.users.manage"].map((permission) => ({ permission })) } } });
  const otherRole = await db.adminRole.create({ data: { name: `other-${tag}`, permissions: { create: [{ permission: "admin.access" }] } } });
  const manager = await db.user.create({ data: { adminRoleId: managerRole.id } });
  const boss = await db.user.create({ data: { adminRoleId: superRole.id } });
  const plain = await db.user.create({ data: {} });
  const created: string[] = [];
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: [manager.id, boss.id, plain.id] } } });
    await db.adminRole.deleteMany({ where: { id: { in: [managerRole.id, otherRole.id, ...created] } } });
  });

  const as = (u: { id: string }, r: { id: string; name: string }, perms: string[]) => { who.ctx = { user: { id: u.id, adminRoleId: r.id, adminRole: { name: r.name } }, permissions: perms }; };
  const asManager = () => as(manager, managerRole, ["admin.access", "admin.roles.manage", "admin.users.manage"]);
  const asSuper = () => as(boss, superRole, ["admin.access", "admin.roles.manage", "admin.users.manage"]);
  const req = (path: string, method: string, body: object) => new NextRequest(`http://localhost${path}`, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  const patchUser = (id: string, body: object) => users.PATCH(req(`/api/admin/users/${id}`, "PATCH", body), { params: Promise.resolve({ id }) });
  const patchRole = (id: string, body: object) => role.PATCH(req(`/api/admin/roles/${id}`, "PATCH", body), { params: Promise.resolve({ id }) });

  it("a role manager cannot grant Super Admin, demote or suspend a Super Admin", async () => {
    asManager();
    expect((await patchUser(plain.id, { roleId: superRole.id })).status).toBe(403);
    expect((await patchUser(boss.id, { roleId: null })).status).toBe(403);
    expect((await patchUser(boss.id, { status: "SUSPENDED", reason: "x" })).status).toBe(403);
    expect((await db.user.findUniqueOrThrow({ where: { id: boss.id } })).adminRoleId).toBe(superRole.id);
    expect((await db.user.findUniqueOrThrow({ where: { id: plain.id } })).adminRoleId).toBeNull();
    // Ordinary role changes still work.
    expect((await patchUser(plain.id, { roleId: otherRole.id })).status).toBe(200);
  });

  it("a role manager cannot hand out role management", async () => {
    asManager();
    expect((await patchRole(otherRole.id, { permissions: ["admin.roles.manage"] })).status).toBe(403);
    expect((await patchRole(otherRole.id, { permissions: ["admin.users.view"] })).status).toBe(200);
    const r = await roles.POST(req("/api/admin/roles", "POST", { name: `esc-${tag}`, permissions: ["admin.roles.manage"] }), { params: Promise.resolve({}) });
    expect(r.status).toBe(403);
  });

  it("a Super Admin can do all of it", async () => {
    asSuper();
    expect((await patchUser(plain.id, { roleId: superRole.id })).status).toBe(200);
    expect((await patchUser(plain.id, { roleId: null })).status).toBe(200);
    const r = await roles.POST(req("/api/admin/roles", "POST", { name: `ok-${tag}`, permissions: ["admin.roles.manage"] }), { params: Promise.resolve({}) });
    expect(r.status).toBe(201);
    created.push(((await r.json()) as { data: { role: { id: string } } }).data.role.id);
  });

  it("the Super Admin role is completed when a permission is missing", async () => {
    await db.adminPermission.deleteMany({ where: { roleId: superRole.id, permission: "admin.audit.view" } });
    await ensureRole(SUPER_ADMIN);
    const perms = await db.adminPermission.findMany({ where: { roleId: superRole.id } });
    expect(perms.map((p) => p.permission)).toContain("admin.audit.view");
  });
});
