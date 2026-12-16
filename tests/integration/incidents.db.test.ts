/**
 * Public incident history: only admin.settings.manage may publish or update, input is validated, every change is
 * audit-logged, the public list carries no author ids, and resolving/reopening keeps resolvedAt consistent.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
vi.mock("@/lib/market/cache", () => ({ cached: (_k: string, _ms: number, fn: () => unknown) => fn() }));
const who = vi.hoisted(() => ({ id: "", perms: [] as string[] }));
vi.mock("@/lib/server/session", async () => {
  const { Errors } = await import("@/lib/server/api");
  return {
    requirePermission: vi.fn(async (p: string) => {
      if (!who.perms.includes(p)) throw Errors.forbidden("Missing permission");
      return { user: { id: who.id }, permissions: who.perms };
    }),
  };
});

describe.skipIf(!url)("incident history", async () => {
  const { db } = await import("@/lib/server/db");
  const admin = await import("@/app/api/admin/incidents/route");
  const updates = await import("@/app/api/admin/incidents/[id]/updates/route");
  const pub = await import("@/app/api/platform/incidents/route");
  const user = await db.user.create({ data: {} });
  who.id = user.id;
  const created: string[] = [];
  afterAll(async () => {
    await db.incident.deleteMany({ where: { id: { in: created } } });
    await db.user.delete({ where: { id: user.id } });
  });

  const post = (body: object) => admin.POST(new NextRequest("http://localhost/api/admin/incidents", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({}) });
  const update = (id: string, body: object) => updates.POST(new NextRequest(`http://localhost/api/admin/incidents/${id}/updates`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id }) });
  const valid = { title: "Devnet RPC errors", severity: "minor", components: ["rpc"], message: "Some Devnet reads fail; retry later." };

  it("refuses to publish without admin.settings.manage", async () => {
    who.perms = ["admin.access"];
    expect((await post(valid)).status).toBe(403);
  });

  it("rejects bad input (unknown component, empty message, future start)", async () => {
    who.perms = ["admin.access", "admin.settings.manage"];
    expect((await post({ ...valid, components: ["kitchen"] })).status).toBe(400);
    expect((await post({ ...valid, message: "" })).status).toBe(400);
    expect((await post({ ...valid, startedAt: new Date(Date.now() + 86_400_000).toISOString() })).status).toBe(400);
  });

  it("publishes, lists publicly without author ids, resolves and reopens, and audits each step", async () => {
    who.perms = ["admin.access", "admin.settings.manage"];
    const res = await post(valid);
    expect(res.status).toBe(201);
    const id = ((await res.json()) as { data: { incident: { id: string } } }).data.incident.id;
    created.push(id);

    const list = (await (await pub.GET(new NextRequest("http://localhost/api/platform/incidents"), { params: Promise.resolve({}) })).json()) as { data: { incidents: Record<string, unknown>[]; open: number } };
    const mine = list.data.incidents.find((i) => i.id === id)!;
    expect(mine).toMatchObject({ title: valid.title, status: "investigating", resolvedAt: null });
    expect(JSON.stringify(mine)).not.toContain(user.id);
    expect(list.data.open).toBeGreaterThanOrEqual(1);

    expect((await update(id, { status: "resolved", message: "Provider recovered." })).status).toBe(200);
    let row = await db.incident.findUniqueOrThrow({ where: { id }, include: { updates: true } });
    expect(row.status).toBe("resolved");
    expect(row.resolvedAt).not.toBeNull();
    expect(row.updates).toHaveLength(2);

    expect((await update(id, { status: "monitoring", message: "Errors came back." })).status).toBe(200);
    row = await db.incident.findUniqueOrThrow({ where: { id }, include: { updates: true } });
    expect(row.resolvedAt).toBeNull();

    const logs = await db.auditLog.findMany({ where: { targetType: "Incident", targetId: id }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => l.action)).toEqual(["admin.incident.created", "admin.incident.updated", "admin.incident.updated"]);
  });

  it("returns 404 for an unknown incident and refuses updates without permission", async () => {
    who.perms = ["admin.access", "admin.settings.manage"];
    expect((await update("does-not-exist", { status: "resolved", message: "x".repeat(5) })).status).toBe(404);
    who.perms = ["admin.access"];
    expect((await update("does-not-exist", { status: "resolved", message: "x".repeat(5) })).status).toBe(403);
  });
});
