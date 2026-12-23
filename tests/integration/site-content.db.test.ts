/**
 * Announcements and extra community links: only admin.settings.manage may change them, drafts never become public,
 * the server sets the publication date, links are limited to the expected sites, and every change is audit-logged.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { cleanExtraLink, cleanSourceUrl } from "@/lib/site-content";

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
const ADMIN = ["admin.access", "admin.settings.manage"];
const req = (path: string, method = "GET", body?: object) => new NextRequest(`http://localhost${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
const none = { params: Promise.resolve({}) };
type Row = { id: string; title: string; publishedAt: string | null; state: string };

describe("link rules", () => {
  it("accepts only https pages on the expected host", () => {
    expect(cleanExtraLink("telegramGroup", "https://t.me/ExampleGroup")).toBe("https://t.me/ExampleGroup");
    for (const bad of ["http://t.me/x", "https://t.me", "https://t.me.evil.com/x", "https://evil.com/t.me/x", "https://user@t.me/x", "https://t.me:444/x", "javascript:alert(1)", "t.me/x"]) expect(cleanExtraLink("telegramGroup", bad), bad).toBeNull();
    expect(cleanExtraLink("discord", "https://t.me/x")).toBeNull();
    expect(cleanSourceUrl("javascript:alert(1)")).toBeNull();
    expect(cleanSourceUrl("https://x.com/THEOZRAN/status/1")).toBe("https://x.com/THEOZRAN/status/1");
  });
});

describe.skipIf(!url)("site content", async () => {
  const { db } = await import("@/lib/server/db");
  const admin = await import("@/app/api/admin/announcements/route");
  const one = await import("@/app/api/admin/announcements/[id]/route");
  const pub = await import("@/app/api/platform/announcements/route");
  const adminLinks = await import("@/app/api/admin/community-links/route");
  const pubLinks = await import("@/app/api/platform/community-links/route");
  const user = await db.user.create({ data: {} });
  who.id = user.id;
  const savedLinks = await db.systemSetting.findUnique({ where: { key: "community-links" } });
  const created: string[] = [];
  afterAll(async () => {
    await db.announcement.deleteMany({ where: { id: { in: created } } });
    await db.systemSetting.deleteMany({ where: { key: "community-links" } });
    if (savedLinks) await db.systemSetting.create({ data: { key: savedLinks.key, value: savedLinks.value as object, updatedById: savedLinks.updatedById } });
    await db.user.delete({ where: { id: user.id } });
  });
  const post = (body: object) => admin.POST(req("/api/admin/announcements", "POST", body), none);
  const patch = (id: string, body: object) => one.PATCH(req(`/api/admin/announcements/${id}`, "PATCH", body), { params: Promise.resolve({ id }) });
  const list = async (topic = "") => ((await (await pub.GET(req(`/api/platform/announcements${topic}`), none)).json()) as { data: { announcements: Row[] } }).data.announcements;
  const valid = { topic: "token", category: "development", title: "Token hub in development", body: "The page is being built." };

  it("refuses changes without the permission", async () => {
    who.perms = ["admin.access"];
    expect((await post(valid)).status).toBe(403);
    expect((await patch("x", { state: "published" })).status).toBe(403);
    expect((await adminLinks.PUT(req("/api/admin/community-links", "PUT", {}), none)).status).toBe(403);
  });

  it("rejects bad input, including a made-up publication date", async () => {
    who.perms = ADMIN;
    expect((await post({ ...valid, category: "moon" })).status).toBe(400);
    expect((await post({ ...valid, title: "" })).status).toBe(400);
    expect((await post({ ...valid, sourceUrl: "javascript:alert(1)" })).status).toBe(400);
    expect((await post({ ...valid, publishedAt: "2030-01-01T00:00:00Z" })).status).toBe(400);
  });

  it("keeps drafts private, publishes with the server's date, archives, and audits each step", async () => {
    who.perms = ADMIN;
    const res = await post(valid);
    expect(res.status).toBe(201);
    const row = ((await res.json()) as { data: { announcement: Row } }).data.announcement;
    created.push(row.id);
    expect(row).toMatchObject({ state: "draft", publishedAt: null });
    expect((await list()).some((a) => a.id === row.id)).toBe(false);

    const t0 = Date.now();
    expect((await patch(row.id, { state: "published" })).status).toBe(200);
    const shown = (await list("?topic=token")).find((a) => a.id === row.id)!;
    expect(shown.title).toBe(valid.title);
    expect(Date.parse(shown.publishedAt!)).toBeGreaterThanOrEqual(t0 - 1000);
    expect(JSON.stringify(shown)).not.toContain(user.id);
    expect((await list("?topic=platform")).some((a) => a.id === row.id)).toBe(false);

    await patch(row.id, { state: "archived" });
    expect((await list()).some((a) => a.id === row.id)).toBe(false);
    await patch(row.id, { state: "published" });
    expect((await list()).find((a) => a.id === row.id)!.publishedAt).toBe(shown.publishedAt);

    const logs = await db.auditLog.findMany({ where: { targetType: "Announcement", targetId: row.id } });
    expect(logs.map((l) => l.action).sort()).toEqual(["admin.announcement.created", ...Array(3).fill("admin.announcement.updated")]);
    expect((await patch("missing", { state: "archived" })).status).toBe(404);
  });

  it("stores only allowed community links and never lets them replace the official ones", async () => {
    who.perms = ADMIN;
    const put = (b: object) => adminLinks.PUT(req("/api/admin/community-links", "PUT", b), none);
    expect((await put({ telegramGroup: "https://evil.example/x" })).status).toBe(400);
    expect((await put({ x: "https://x.com/other" })).status).toBe(400);
    expect((await put({ telegramGroup: "https://t.me/ExampleGroup", discord: "" })).status).toBe(200);
    const read = async () => ((await (await pubLinks.GET(req("/api/platform/community-links"), none)).json()) as { data: { official: { x: string }; extra: object } }).data;
    expect(await read()).toMatchObject({ official: { x: "https://x.com/THEOZRAN" }, extra: { telegramGroup: "https://t.me/ExampleGroup" } });
    // A value written past the API is still filtered when read.
    await db.systemSetting.update({ where: { key: "community-links" }, data: { value: { telegramGroup: "https://evil.example/x" } } });
    expect((await read()).extra).toEqual({});
  });
});
