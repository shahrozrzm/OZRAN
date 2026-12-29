/**
 * Old sessions are removed after a while (retention.ts), so the "new device" warning must not depend on them: an account
 * that has signed in before gets it, a brand-new one does not. Cookies and headers are mocked; the database is real.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";

const ua = vi.hoisted(() => ({ value: "" }));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined, set: () => {}, delete: () => {} })),
  headers: vi.fn(async () => new Headers({ "user-agent": ua.value, "cf-connecting-ip": "192.0.2.7" })),
}));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("new-device warning", async () => {
  const { db } = await import("@/lib/server/db");
  const { createSession, recordFailedLogin } = await import("@/lib/server/session");
  const users: string[] = [];
  const tag = `nd${Date.now()}`;
  afterAll(async () => {
    await db.loginEvent.deleteMany({ where: { identifier: { startsWith: tag } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });
  const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Safari/604.1", PC = "Mozilla/5.0 (Windows NT 10.0) Firefox/145.0";
  const signIn = async (id: string, agent: string) => { ua.value = agent; await createSession(id, "wallet"); };
  const warnings = (id: string) => db.notification.count({ where: { userId: id, type: "SECURITY_ALERT", title: "notifications.newDevice.title" } });

  it("not at the first sign-in, not on a known device, but on another one", async () => {
    const u = await db.user.create({ data: {} }); users.push(u.id);
    await signIn(u.id, PHONE);
    await signIn(u.id, PHONE);
    expect(await warnings(u.id)).toBe(0);
    await signIn(u.id, PC);
    expect(await warnings(u.id)).toBe(1);
  });

  it("also when the account's old sessions have been removed", async () => {
    const u = await db.user.create({ data: {} }); users.push(u.id);
    await signIn(u.id, PHONE);
    await db.session.deleteMany({ where: { userId: u.id } });
    await signIn(u.id, PC);
    expect(await warnings(u.id)).toBe(1);
  });

  it("repeated failures are logged without the full email address", async () => {
    const email = `${tag}@example.com`;
    for (let i = 0; i < 5; i++) await recordFailedLogin("google", email, "account_suspended");
    const rows = await db.auditLog.findMany({ where: { action: "auth.repeated_failures", createdAt: { gte: new Date(Date.now() - 60_000) } }, orderBy: { createdAt: "desc" }, take: 5 });
    expect(rows.some((r) => JSON.stringify(r.meta).includes("nd…@example.com"))).toBe(true);
    expect(rows.some((r) => JSON.stringify(r.meta).includes(email))).toBe(false);
  });
});
