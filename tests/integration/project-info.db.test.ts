/**
 * Roadmap changes, the administrators' second factor, token page settings, project news and abuse signals, against a real
 * database and the real session code: who may do what, what is refused, what is audited and what stays private.
 */
import { existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { codeAt, stepAt } from "@/lib/totp";
import { NEEDS_AUDIT, ROADMAP } from "@/lib/roadmap";

const env = existsSync(".env") ? readFileSync(".env", "utf8") : "";
const url = process.env.DATABASE_URL ?? /^DATABASE_URL="?([^"\n]+)"?/m.exec(env)?.[1];
if (url) process.env.DATABASE_URL = url;
process.env.SESSION_SECRET ??= "test-only-session-secret-0123456789abcdef";

const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => (jar.token ? { value: jar.token } : undefined), set: () => {}, delete: () => {} })), headers: vi.fn(async () => new Headers()) }));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
vi.mock("@/lib/market/cache", () => ({ cached: (_k: string, _ms: number, fn: () => unknown) => fn() }));

const req = (method = "GET", body?: object) => new NextRequest("http://localhost/x", { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
const none = { params: Promise.resolve({}) };
const read = async <T,>(r: Response) => (await r.json()) as { data: T; error?: { code: string; message: string } };

describe.skipIf(!url)("project information and administrator security", async () => {
  const { db } = await import("@/lib/server/db");
  const { hashToken } = await import("@/lib/server/session");
  const roadmap = await import("@/app/api/admin/roadmap/route");
  const roadmapPublic = await import("@/app/api/platform/roadmap/route");
  const factor = await import("@/app/api/admin/second-factor/route");
  const factorOf = await import("@/app/api/admin/second-factor/[userId]/route");
  const hub = await import("@/app/api/admin/token-hub/route");
  const hubPublic = await import("@/app/api/platform/token-hub/route");
  const config = await import("@/app/api/admin/config/route");
  const signals = await import("@/app/api/admin/signals/route");
  const ticket = await import("@/app/api/support/tickets/[id]/route");
  const { open, seal } = await import("@/lib/server/second-factor");

  const tag = randomUUID().slice(0, 8);
  const users: string[] = [], roles: string[] = [];
  const savedHub = await db.systemSetting.findUnique({ where: { key: "token-hub" } });
  async function role(name: string, permissions: string[]) {
    const existing = await db.adminRole.findUnique({ where: { name } });
    if (existing) return existing.id;
    const r = await db.adminRole.create({ data: { name, permissions: { create: permissions.map((permission) => ({ permission })) } } });
    roles.push(r.id);
    return r.id;
  }
  async function person(roleId?: string, data: object = {}) {
    // Among the oldest accounts: news goes to the first 5000, and a much used test database holds more than that.
    const u = await db.user.create({ data: { createdAt: new Date("2020-01-01"), ...(roleId ? { adminRoleId: roleId } : {}), ...data } });
    users.push(u.id);
    return { id: u.id, token: await signIn(u.id) };
  }
  async function signIn(userId: string, createdAt = new Date()) {
    const token = randomUUID();
    await db.session.create({ data: { userId, tokenHash: hashToken(token), method: "wallet", createdAt, expiresAt: new Date(Date.now() + 86_400_000) } });
    return token;
  }
  const all = ["admin.access", "admin.settings.manage", "admin.users.view", "admin.support.manage"];
  const manager = await person(await role(`Manager ${tag}`, all));
  const viewer = await person(await role(`Viewer ${tag}`, ["admin.access"]));
  const chief = await person(await role("Super Admin", [...all, "admin.roles.manage"]));
  const reader = await person();
  const quiet = await person(undefined, { settings: { create: { notifyProjectUpdates: false } } });
  const item = ROADMAP.find((i) => (i.status === "partial" || i.status === "planned") && !NEEDS_AUDIT.includes(i.key))!;

  beforeEach(() => { jar.token = manager.token; });
  afterAll(async () => {
    await db.roadmapChange.deleteMany({ where: { createdById: { in: users } } });
    await db.notification.deleteMany({ where: { title: "notifications.roadmapChanged.title", data: { path: ["item"], equals: item.key } } });
    await db.systemSetting.deleteMany({ where: { key: "token-hub" } });
    if (savedHub) await db.systemSetting.create({ data: { key: savedHub.key, value: savedHub.value as object, updatedById: savedHub.updatedById } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.adminRole.deleteMany({ where: { id: { in: roles } } });
  });

  describe("roadmap", () => {
    const body = { itemKey: item.key, toStatus: "delayed", note: "Waiting for a reviewer" };
    it("needs the permission and a fresh sign-in", async () => {
      jar.token = "";
      expect((await roadmap.POST(req("POST", body), none)).status).toBe(401);
      for (const t of [reader.token, viewer.token]) { jar.token = t; expect((await roadmap.POST(req("POST", body), none)).status).toBe(403); }
      jar.token = await signIn(manager.id, new Date(Date.now() - 13 * 3_600_000));
      expect((await roadmap.POST(req("POST", body), none)).status).toBeGreaterThanOrEqual(400);
      expect(await db.roadmapChange.count({ where: { createdById: { in: users } } })).toBe(0);
    });
    it("refuses finished work without evidence, bad links, short reasons, and fund code before the audit", async () => {
      for (const b of [{ ...body, toStatus: "completed" }, { ...body, note: "short" }, { ...body, toStatus: "completed", evidenceUrl: "javascript:alert(1)" }, { ...body, toStatus: "moon" }, { ...body, itemKey: "nope" }, { ...body, fromStatus: "completed" }, { itemKey: "mainnet", toStatus: "completed", note: "It is all done now", evidenceUrl: "https://example.com/x" }]) {
        expect((await roadmap.POST(req("POST", b), none)).status, JSON.stringify(b)).toBe(400);
      }
    });
    it("publishes a change with its reason but not its author, audits it, and tells those who want updates", async () => {
      expect((await roadmap.POST(req("POST", body), none)).status).toBe(201);
      const text = await (await roadmapPublic.GET(req(), none)).text();
      const [row] = (JSON.parse(text) as { data: { changes: object[] } }).data.changes;
      expect(row).toMatchObject({ itemKey: item.key, fromStatus: item.status, toStatus: "delayed", note: body.note });
      expect(text).not.toContain(manager.id);
      expect(await db.auditLog.count({ where: { actorId: manager.id, action: "admin.roadmap.changed", targetId: item.key } })).toBe(1);
      const told = (id: string) => db.notification.count({ where: { userId: id, title: "notifications.roadmapChanged.title" } });
      expect([await told(reader.id), await told(quiet.id)]).toEqual([1, 0]);
      expect((await roadmap.POST(req("POST", body), none)).status).toBe(400); // the same status again
    });
  });

  describe("second factor", () => {
    let secret = "", codes: string[] = [];
    const give = (code: string, off = false) => factor.PATCH(req("PATCH", { code, off }), none);
    /** Rewinds the used step, so the current code can be used again in the next check without waiting 30 seconds. */
    const rewind = () => db.adminSecondFactor.update({ where: { userId: manager.id }, data: { lastStep: 0 } });
    const now = () => codeAt(secret, stepAt());

    it("is only for administrators, and an unconfirmed setup asks for nothing", async () => {
      jar.token = reader.token;
      expect((await factor.POST(req("POST"), none)).status).toBe(403);
      jar.token = manager.token;
      ({ secret } = (await read<{ secret: string }>(await factor.POST(req("POST"), none))).data);
      expect((await config.GET(req(), none)).status).toBe(200);
      expect((await factor.PUT(req("PUT", { code: "000000" }), none)).status).toBeGreaterThanOrEqual(400);
      expect((await db.adminSecondFactor.findUniqueOrThrow({ where: { userId: manager.id } })).confirmedAt).toBeNull();
    });
    it("keeps the secret encrypted and bound to the account", async () => {
      const row = await db.adminSecondFactor.findUniqueOrThrow({ where: { userId: manager.id } });
      expect(row.secret).not.toContain(secret);
      expect(await open(row.secret, manager.id)).toBe(secret);
      await expect(open(row.secret, reader.id)).rejects.toThrow();
      expect(await seal("x", "a")).not.toBe(await seal("x", "a"));
    });
    it("turns on with a first code and shows eight recovery codes once", async () => {
      const r = await read<{ recoveryCodes: string[] }>(await factor.PUT(req("PUT", { code: now() }), none));
      codes = r.data.recoveryCodes;
      expect(new Set(codes).size).toBe(8);
      const row = await db.adminSecondFactor.findUniqueOrThrow({ where: { userId: manager.id } });
      for (const c of codes) expect(JSON.stringify(row)).not.toContain(c);
      expect((await config.GET(req(), none)).status).toBe(200); // this session gave the code
      expect((await factor.POST(req("POST"), none)).status).toBe(409); // cannot be replaced while it is on
    });
    it("closes every admin route and staff view to a new session until the code is given", async () => {
      const t = await db.supportTicket.create({ data: { userId: reader.id, category: "OTHER", subject: "Hello" } });
      jar.token = await signIn(manager.id);
      for (const r of [config.GET, signals.GET, hub.GET, roadmap.GET]) {
        const res = await r(req(), none);
        expect(res.status).toBe(403);
        expect((await read(res)).error?.code).toBe("SECOND_FACTOR_REQUIRED");
      }
      const view = () => ticket.GET(req(), { params: Promise.resolve({ id: t.id }) });
      expect((await view()).status).toBeGreaterThanOrEqual(403);
      expect((await give("000000")).status).toBeGreaterThanOrEqual(400);
      await rewind();
      const code = now();
      expect((await give(code)).status).toBe(200);
      expect((await config.GET(req(), none)).status).toBe(200);
      expect((await view()).status).toBe(200);
      // The same code does not open another session.
      jar.token = await signIn(manager.id);
      expect((await give(code)).status).toBeGreaterThanOrEqual(400);
      expect((await config.GET(req(), none)).status).toBe(403);
    });
    it("lets only one of two simultaneous requests use a code", async () => {
      await rewind();
      jar.token = await signIn(manager.id);
      const code = now();
      const got = (await Promise.all([give(code), give(code), give(code)])).map((r) => r.status);
      expect(got.filter((s) => s === 200)).toHaveLength(1);
    });
    it("asks again after 12 hours", async () => {
      jar.token = await signIn(manager.id);
      await rewind();
      expect((await give(now())).status).toBe(200);
      const s = await db.session.findUniqueOrThrow({ where: { tokenHash: hashToken(jar.token) } });
      await db.adminSecondFactorPass.update({ where: { sessionId: s.id }, data: { at: new Date(Date.now() - 12 * 3_600_000 - 1000) } });
      expect((await config.GET(req(), none)).status).toBe(403);
    });
    it("accepts each recovery code once, however it is typed", async () => {
      jar.token = await signIn(manager.id);
      expect((await give(` ${codes[0].toLowerCase().replace("-", " ")} `)).status).toBe(200);
      expect((await config.GET(req(), none)).status).toBe(200);
      jar.token = await signIn(manager.id);
      expect((await give(codes[0])).status).toBeGreaterThanOrEqual(400);
      expect((await read<{ recoveryLeft: number }>(await factor.GET(req(), none))).data.recoveryLeft).toBe(7);
    });
    it("can be removed by a Super Admin only, who cannot remove their own this way; the person is told", async () => {
      const remove = (userId: string) => factorOf.DELETE(req("DELETE"), { params: Promise.resolve({ userId }) });
      jar.token = viewer.token;
      expect((await remove(manager.id)).status).toBe(403);
      jar.token = chief.token;
      expect((await remove(chief.id)).status).toBe(400);
      expect((await remove(viewer.id)).status).toBe(404);
      expect((await remove(manager.id)).status).toBe(200);
      expect(await db.notification.count({ where: { userId: manager.id, title: "notifications.secondFactorRemoved.title" } })).toBe(1);
      jar.token = await signIn(manager.id);
      expect((await config.GET(req(), none)).status).toBe(200);
    });
    it("turns off with a code, and records every step without the codes", async () => {
      jar.token = manager.token;
      ({ secret } = (await read<{ secret: string }>(await factor.POST(req("POST"), none))).data);
      expect((await factor.PUT(req("PUT", { code: now() }), none)).status).toBe(200);
      expect((await give("000000", true)).status).toBeGreaterThanOrEqual(400);
      await rewind();
      expect((await give(now(), true)).status).toBe(200);
      expect(await db.adminSecondFactor.count({ where: { userId: manager.id } })).toBe(0);
      const log = await db.auditLog.findMany({ where: { targetId: manager.id, action: { startsWith: "admin.second_factor" } } });
      for (const a of ["enabled", "failed", "passed", "recovery_used", "removed_by_admin", "disabled"]) expect(log.some((l) => l.action === `admin.second_factor.${a}`), a).toBe(true);
      expect(JSON.stringify(log)).not.toContain(secret);
    });
  });

  describe("token page settings", () => {
    it("hides only optional sections, stores no figures or addresses, and audits", async () => {
      jar.token = viewer.token;
      expect((await hub.PUT(req("PUT", { hidden: [], progress: null }), none)).status).toBe(403);
      jar.token = manager.token;
      for (const bad of [{ hidden: ["trade"], progress: null }, { hidden: [], progress: null, price: "1" }, { hidden: [], progress: { stage: "moon", note: "x" } }]) expect((await hub.PUT(req("PUT", bad), none)).status, JSON.stringify(bad)).toBe(400);
      expect((await hub.PUT(req("PUT", { hidden: ["activity"], progress: { stage: "inProgress", note: "The page is being tested." } }), none)).status).toBe(200);
      const { data } = await read<{ hidden: string[]; progress: { stage: string; note: string } }>(await hubPublic.GET(req(), none));
      expect(data).toMatchObject({ hidden: ["activity"], progress: { stage: "inProgress", note: "The page is being tested." } });
      expect(await db.auditLog.count({ where: { actorId: manager.id, action: "admin.token_hub.updated" } })).toBe(1);
    });
  });

  it("the configuration view shows names and states, never a secret's value", async () => {
    const text = await (await config.GET(req(), none)).text();
    for (const v of [process.env.SESSION_SECRET, process.env.DATABASE_URL].filter(Boolean)) expect(text).not.toContain(v!);
    expect(text).toContain("mainnet");
  });

  it("abuse signals point at shared addresses without showing them", async () => {
    const ip = `2001:db8::${randomUUID().slice(0, 4)}:${randomUUID().slice(0, 4)}`;
    // New accounts: only those of the last 30 days are looked at.
    const fresh = () => person(undefined, { createdAt: new Date() });
    const host = await fresh();
    const guests = await Promise.all(Array.from({ length: 5 }, fresh));
    for (const g of guests) {
      await db.referral.create({ data: { referrerId: host.id, referredId: g.id, code: tag } });
      await db.loginEvent.create({ data: { userId: g.id, method: "wallet", success: true, ipAddress: ip } });
    }
    await db.loginEvent.create({ data: { userId: host.id, method: "wallet", success: true, ipAddress: ip } });
    jar.token = viewer.token;
    expect((await signals.GET(req(), none)).status).toBe(403);
    jar.token = manager.token;
    const text = await (await signals.GET(req(), none)).text();
    const { data } = JSON.parse(text) as { data: { referrals: { userId: string; total: number; sameAsReferrer: number; largestGroup: number }[]; signUps: { accounts: number; userIds: string[] }[] } };
    expect(data.referrals.find((r) => r.userId === host.id)).toMatchObject({ total: 5, sameAsReferrer: 5, largestGroup: 5 });
    expect(data.signUps.find((s) => s.userIds.includes(host.id))).toMatchObject({ accounts: 6 });
    expect(text).not.toContain(ip);
    expect((await db.user.findUniqueOrThrow({ where: { id: host.id } })).status).toBe("ACTIVE");
  });
});
