/** Token and launch management in the admin area: who may use it, what it changes, and that a stuck migration is due again. */
import { existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";
import { MAX_AUTO_MIGRATION_ATTEMPTS, migrationDue } from "@/lib/launchpad/curve-phase";

const env = existsSync(".env") ? readFileSync(".env", "utf8") : "";
const url = process.env.DATABASE_URL ?? /^DATABASE_URL="?([^"\n]+)"?/m.exec(env)?.[1];
if (url) process.env.DATABASE_URL = url;
process.env.SESSION_SECRET ??= "test-only-session-secret-0123456789abcdef";
const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => (jar.token ? { value: jar.token } : undefined), set: () => {}, delete: () => {} })), headers: vi.fn(async () => new Headers()) }));

describe.skipIf(!url)("admin: tokens and launches", async () => {
  const { db } = await import("@/lib/server/db");
  const { hashToken } = await import("@/lib/server/session");
  const list = await import("@/app/api/admin/launches/route");
  const one = await import("@/app/api/admin/launches/[id]/route");
  const tag = randomUUID().slice(0, 8), key = () => Keypair.generate().publicKey.toBase58();
  const users: string[] = [], roles: string[] = [], curves: string[] = [];
  async function person(permissions: string[]) {
    const r = await db.adminRole.create({ data: { name: `L ${randomUUID().slice(0, 8)}`, permissions: { create: permissions.map((permission) => ({ permission })) } } });
    const u = await db.user.create({ data: { adminRoleId: r.id } }), token = randomUUID();
    roles.push(r.id); users.push(u.id);
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(token), method: "wallet", expiresAt: new Date(Date.now() + 86_400_000) } });
    return token;
  }
  async function curve(data: object) {
    const c = await db.bondingCurve.create({ data: {
      address: key(), network: "devnet", mint: key(), creator: key(), platformTreasury: key(), decimals: 6, tokenName: `Launch ${tag}`,
      virtualSol: "1", virtualToken: "1", vs: "1", vt: "1", realSol: "0", realToken: "1", curveSupply: "1", migrationTokens: "1", graduationSol: "1", migrationReserve: "1",
      platformFeeBps: 0, creatorFeeBps: 0, lpMode: "burn", protection: {}, startAt: new Date(), protectionEndAt: new Date(), createdAtChain: new Date(), ...data,
    } });
    curves.push(c.id);
    return c;
  }
  const get = async (query: string) => { const r = await list.GET(new NextRequest(`http://localhost/x?${query}`), { params: Promise.resolve({}) }); return { status: r.status, data: (await r.json()).data }; };
  const patch = async (id: string, body: object) => (await one.PATCH(new NextRequest("http://localhost/x", { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id }) })).status;
  const reason = "Checked by a person first";
  const viewer = await person(["admin.access", "admin.projects.view"]);
  const manager = await person(["admin.access", "admin.projects.view", "admin.launches.manage"]);

  afterAll(async () => {
    await db.bondingCurve.deleteMany({ where: { id: { in: curves } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.adminRole.deleteMany({ where: { id: { in: roles } } });
  });

  it("reading and changing need their own permissions, and a change needs a reason", async () => {
    const c = await curve({});
    jar.token = "";
    expect((await get("")).status).toBe(401);
    jar.token = viewer;
    expect((await get(`q=${c.mint}`)).data).toMatchObject({ total: 1, curves: [{ id: c.id, hidden: false }] });
    expect(await patch(c.id, { action: "hide", reason })).toBe(403);
    jar.token = manager;
    expect(await patch(c.id, { action: "hide", reason: "short" })).toBeGreaterThanOrEqual(400);
    expect(await patch("no-such-curve", { action: "hide", reason })).toBe(404);
    expect((await db.bondingCurve.findUniqueOrThrow({ where: { id: c.id } })).hidden).toBe(false);
  });

  it("hides once, shows again, and records who and why", async () => {
    const c = await curve({});
    jar.token = manager;
    expect((await Promise.all([1, 2, 3].map(() => patch(c.id, { action: "hide", reason })))).sort()).toEqual([200, 400, 400]);
    expect((await get(`filter=hidden&q=Launch ${tag}`)).data.curves.map((x: { id: string }) => x.id)).toEqual([c.id]);
    expect(await patch(c.id, { action: "show", reason })).toBe(200);
    const log = await db.auditLog.findMany({ where: { targetType: "BondingCurve", targetId: c.id }, orderBy: { createdAt: "asc" } });
    expect(log.map((l) => l.action)).toEqual(["admin.launch.hide", "admin.launch.show"]);
    expect(log[0].meta).toMatchObject({ reason, address: c.address });
  });

  it("a stuck migration is due again; one that is running, waiting or finished is left alone", async () => {
    const stuck = await curve({ phase: "MANUAL_INTERVENTION", migrationAttempts: MAX_AUTO_MIGRATION_ATTEMPTS, nextMigrationAt: new Date(Date.now() + 3_600_000), lastMigrationError: "timeout" });
    jar.token = manager;
    expect(migrationDue(stuck, new Date())).toBe(false);
    expect((await get(`filter=attention&q=${stuck.address}`)).data.total).toBe(1);
    expect(await patch(stuck.id, { action: "retry", reason })).toBe(200);
    expect(migrationDue(await db.bondingCurve.findUniqueOrThrow({ where: { id: stuck.id } }), new Date())).toBe(true);
    for (const phase of ["ACTIVE", "THRESHOLD_REACHED", "MIGRATION_PENDING", "MIGRATED"]) expect(await patch((await curve({ phase, migrationAttempts: 2 })).id, { action: "retry", reason }), phase).toBe(400);
  });
});
