/**
 * The ready-made Moderator role against a real database: a moderator can restrict and reinstate ordinary accounts and
 * answer support tickets, but cannot restrict another admin, change anyone's role, create roles, or touch fees and
 * settings. A Moderator role that already exists keeps its saved permissions until an admin applies the preset.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

const who = vi.hoisted(() => ({ ctx: null as null | { user: { id: string; adminRoleId: string | null; adminRole: { name: string } | null }; permissions: string[]; session?: { createdAt: Date } } }));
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
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));

describe.skipIf(!url)("ready-made Moderator role (real database)", async () => {
  const { db } = await import("@/lib/server/db");
  const { DEFAULT_ROLES, ROLE_PRESETS } = await import("@/lib/auth/permissions");
  const users = await import("@/app/api/admin/users/[id]/route");
  const roles = await import("@/app/api/admin/roles/route");
  const role = await import("@/app/api/admin/roles/[id]/route");
  const fees = await import("@/app/api/admin/fees/route");
  const tickets = await import("@/app/api/support/tickets/[id]/route");
  const tag = Date.now();
  const preset = DEFAULT_ROLES.Moderator.permissions;
  // A role with the preset's permissions under a test name, so the shared "Moderator" row is left alone.
  const modRole = await db.adminRole.create({ data: { name: `mod-${tag}`, permissions: { create: preset.map((permission) => ({ permission })) } } });
  const otherAdminRole = await db.adminRole.create({ data: { name: `fin-${tag}`, permissions: { create: [{ permission: "admin.access" }] } } });
  const moderator = await db.user.create({ data: { adminRoleId: modRole.id } });
  const otherAdmin = await db.user.create({ data: { adminRoleId: otherAdminRole.id } });
  const member = await db.user.create({ data: {} });
  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: [moderator.id, otherAdmin.id, member.id] } } });
    await db.adminRole.deleteMany({ where: { id: { in: [modRole.id, otherAdminRole.id] } } });
  });

  const asModerator = () => { who.ctx = { user: { id: moderator.id, adminRoleId: modRole.id, adminRole: { name: modRole.name } }, permissions: [...preset], session: { createdAt: new Date() } }; };
  const asMember = () => { who.ctx = { user: { id: member.id, adminRoleId: null, adminRole: null }, permissions: [], session: { createdAt: new Date() } }; };
  const req = (path: string, method: string, body: object) => new NextRequest(`http://localhost${path}`, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  const patchUser = (id: string, body: object) => users.PATCH(req(`/api/admin/users/${id}`, "PATCH", body), { params: Promise.resolve({ id }) });

  it("the preset holds moderation permissions only: nothing financial, no settings, no roles", () => {
    expect(preset).toEqual(expect.arrayContaining(["admin.users.manage", "admin.projects.moderate", "admin.users.view"]));
    for (const p of ["admin.fees.view", "admin.fees.manage", "admin.settings.manage", "admin.roles.manage", "admin.launches.manage", "admin.reports.view"]) expect(preset).not.toContain(p);
    expect(ROLE_PRESETS.Moderator).toEqual(preset);
    expect(ROLE_PRESETS["Super Admin"]).toBeUndefined();
  });

  it("restricts and reinstates an ordinary account, with an audit entry", async () => {
    asModerator();
    expect((await patchUser(member.id, { status: "RESTRICTED", reason: "spam" })).status).toBe(200);
    expect((await db.user.findUniqueOrThrow({ where: { id: member.id } })).status).toBe("RESTRICTED");
    expect((await patchUser(member.id, { status: "ACTIVE" })).status).toBe(200);
    expect((await db.user.findUniqueOrThrow({ where: { id: member.id } })).status).toBe("ACTIVE");
    const entries = await db.auditLog.count({ where: { actorId: moderator.id, targetId: member.id } });
    expect(entries).toBeGreaterThanOrEqual(2);
  });

  it("cannot restrict another admin, change roles, create roles, or change fees", async () => {
    asModerator();
    expect((await patchUser(otherAdmin.id, { status: "SUSPENDED", reason: "x" })).status).toBe(403);
    expect((await db.user.findUniqueOrThrow({ where: { id: otherAdmin.id } })).status).toBe("ACTIVE");
    expect((await patchUser(member.id, { roleId: modRole.id })).status).toBe(403);
    expect((await patchUser(moderator.id, { status: "ACTIVE" })).status).toBe(403);
    expect((await roles.POST(req("/api/admin/roles", "POST", { name: `x-${tag}`, permissions: [] }), { params: Promise.resolve({}) })).status).toBe(403);
    expect((await role.PATCH(req(`/api/admin/roles/${modRole.id}`, "PATCH", { permissions: [...preset, "admin.fees.manage"] }), { params: Promise.resolve({ id: modRole.id }) })).status).toBe(403);
    expect((await fees.PUT(req("/api/admin/fees", "PUT", { fee: "token_creation", network: "devnet", amount: "1" }), { params: Promise.resolve({}) })).status).toBe(403);
  });

  it("answers a support ticket and changes its status", async () => {
    const t = await db.supportTicket.create({ data: { userId: member.id, subject: "Help", category: "account" } });
    asModerator();
    const reply = await tickets.POST(req(`/api/support/tickets/${t.id}`, "POST", { body: "We are looking into it." }), { params: Promise.resolve({ id: t.id }) });
    expect(reply.status).toBe(200);
    const msg = await db.supportMessage.findFirstOrThrow({ where: { ticketId: t.id } });
    expect(msg).toMatchObject({ fromStaff: true, internal: false, authorId: moderator.id });
    const upd = await tickets.PATCH(req(`/api/support/tickets/${t.id}`, "PATCH", { status: "resolved", priority: "high" }), { params: Promise.resolve({ id: t.id }) });
    expect(upd.status).toBe(200);
    expect(await db.supportTicket.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ status: "resolved", priority: "high" });
    // The member still cannot act as staff on their own ticket.
    asMember();
    const own = await tickets.PATCH(req(`/api/support/tickets/${t.id}`, "PATCH", { priority: "urgent" }), { params: Promise.resolve({ id: t.id }) });
    expect(own.status).toBe(403);
  });

  it("a Support role answers tickets but cannot touch accounts or projects, and needs a recent sign-in to act", async () => {
    const support = DEFAULT_ROLES.Support.permissions;
    expect(support).toEqual(["admin.access", "admin.users.view", "admin.support.manage"]);
    const as = (permissions: string[], signedInAt = new Date()) => { who.ctx = { user: { id: moderator.id, adminRoleId: modRole.id, adminRole: { name: "Support" } }, permissions, session: { createdAt: signedInAt } }; };
    const t = await db.supportTicket.create({ data: { userId: member.id, subject: "Lost access", category: "account" } });
    const reply = () => tickets.POST(req(`/api/support/tickets/${t.id}`, "POST", { body: "Please try again now." }), { params: Promise.resolve({ id: t.id }) });
    as(support);
    expect((await reply()).status).toBe(200);
    expect((await tickets.PATCH(req(`/api/support/tickets/${t.id}`, "PATCH", { priority: "high" }), { params: Promise.resolve({ id: t.id }) })).status).toBe(200);
    expect((await patchUser(member.id, { status: "SUSPENDED", reason: "x" })).status).toBe(403);
    expect((await db.user.findUniqueOrThrow({ where: { id: member.id } })).status).toBe("ACTIVE");
    // Reading only: no replies in OZRAN's name.
    as(["admin.access", "admin.users.view"]);
    expect((await reply()).status).toBe(403);
    // A 30-day session left open somewhere cannot answer as OZRAN.
    as(support, new Date(Date.now() - 13 * 3600_000));
    const old = await reply();
    expect(old.status).toBe(403);
    expect(((await old.json()) as { error: { code: string } }).error.code).toBe("SIGN_IN_AGAIN");
    expect(await db.supportMessage.count({ where: { ticketId: t.id } })).toBe(1);
  });

  it("an existing role keeps its saved permissions; only an explicit, audited update applies the preset", async () => {
    const old = await db.adminRole.create({ data: { name: `old-mod-${tag}`, permissions: { create: ["admin.access", "admin.users.view"].map((permission) => ({ permission })) } } });
    try {
      const boss = { user: { id: otherAdmin.id, adminRoleId: otherAdminRole.id, adminRole: { name: otherAdminRole.name } }, permissions: ["admin.access", "admin.users.view", "admin.roles.manage"] };
      who.ctx = boss;
      const list = await roles.GET(new NextRequest("http://localhost/api/admin/roles"), { params: Promise.resolve({}) });
      const body = (await list.json()) as { data: { presets: Record<string, string[]>; roles: { id: string; permissions: string[] }[] } };
      expect(body.data.presets.Moderator).toEqual(preset);
      expect(body.data.roles.find((r) => r.id === old.id)!.permissions.sort()).toEqual(["admin.access", "admin.users.view"]);
      const applied = await role.PATCH(req(`/api/admin/roles/${old.id}`, "PATCH", { permissions: body.data.presets.Moderator }), { params: Promise.resolve({ id: old.id }) });
      expect(applied.status).toBe(200);
      const now = await db.adminPermission.findMany({ where: { roleId: old.id } });
      expect(now.map((p) => p.permission).sort()).toEqual([...preset].sort());
      expect(await db.auditLog.count({ where: { action: "admin.role.updated", targetId: old.id } })).toBe(1);
    } finally {
      await db.adminRole.delete({ where: { id: old.id } });
    }
  });
});
