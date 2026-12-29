/**
 * F-04: a CSV export of users is audit-logged. F-05: `?admins=false` means "not only admins" (it used to coerce to
 * true). F-06: resolving an unknown error event is 404, not 500. Session and audit are mocked; the database is real.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const who = vi.hoisted(() => ({ id: "", audits: [] as { action: string }[] }));
vi.mock("@/lib/server/session", () => ({ requirePermission: vi.fn(async () => ({ user: { id: who.id }, permissions: [] })) }));
vi.mock("@/lib/server/audit", () => ({ audit: vi.fn(async (e: { action: string }) => { who.audits.push(e); }) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("admin users list and error events", async () => {
  const { db } = await import("@/lib/server/db");
  const users = await import("@/app/api/admin/users/route");
  const errors = await import("@/app/api/admin/errors/[id]/route");
  const made: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: made } } }); });
  const get = (qs: string) => users.GET(new NextRequest(`http://localhost/api/admin/users?${qs}`), { params: Promise.resolve({}) });

  it("admins=false does not filter to admins; admins=true does", async () => {
    const u = await db.user.create({ data: { username: `plain${Date.now()}` } });
    made.push(u.id);
    const body = async (qs: string) => (await (await get(qs)).json()) as { data: { items: { id: string }[] } };
    expect((await body(`q=${u.id}&admins=false`)).data.items.map((i) => i.id)).toEqual([u.id]);
    expect((await body(`q=${u.id}&admins=true`)).data.items).toEqual([]);
    expect((await get("admins=maybe")).status).toBe(400);
  });

  it("a CSV export writes an audit entry", async () => {
    who.audits = [];
    const r = await get("format=csv");
    expect(r.status).toBe(200);
    expect(who.audits.map((a) => a.action)).toEqual(["admin.users.export"]);
  });

  it("resolving an unknown error event is 404", async () => {
    const r = await errors.PATCH(new NextRequest("http://localhost/api/admin/errors/nope", { method: "PATCH", body: JSON.stringify({ resolved: true }), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: "nope" }) });
    expect(r.status).toBe(404);
  });
});
