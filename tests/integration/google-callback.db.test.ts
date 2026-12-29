/**
 * F-07: Google sign-in must not open a session for a SUSPENDED (or DELETED) account found by its email, nor link
 * Google to it; and the stored `next` is sanitized again before the redirect. Google's endpoints and the cookie jar
 * are mocked; the database is real.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { serverEnv } from "@/lib/env";
import { FORMER_SITE_HOSTS } from "@/lib/site-address";

const jar = vi.hoisted(() => ({ value: "" as string, sessions: [] as string[] }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => (jar.value ? { value: jar.value } : undefined), delete: () => {} })) }));
vi.mock("@/lib/server/session", () => ({
  bootstrapAdmin: vi.fn(async () => {}), getSession: vi.fn(async () => null), recordFailedLogin: vi.fn(async () => {}),
  createSession: vi.fn(async (id: string) => { jar.sessions.push(id); }),
}));
vi.mock("@/lib/server/audit", () => ({ audit: vi.fn(async () => {}) }));
vi.mock("@/lib/server/notify", () => ({ notify: vi.fn(async () => {}) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)("google callback", async () => {
  const { db } = await import("@/lib/server/db");
  const { GET } = await import("@/app/api/auth/google/callback/route");
  const made: string[] = [];
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: made } } }); });
  afterEach(() => { vi.unstubAllGlobals(); jar.sessions = []; });

  function google(email: string, sub: string) {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => String(u).includes("/token")
      ? Response.json({ access_token: "t" })
      : Response.json({ sub, email, email_verified: true })));
  }
  const call = (next: string, site = "http://localhost") => {
    jar.value = JSON.stringify({ state: "s", verifier: "v", mode: "login", next });
    return GET(new NextRequest(`${site}/api/auth/google/callback?code=c&state=s`));
  };

  it("a suspended account matched by email gets no session and no Google link", async () => {
    const email = `susp${Date.now()}@example.com`;
    const u = await db.user.create({ data: { email, status: "SUSPENDED" } });
    made.push(u.id);
    google(email, `sub-${u.id}`);
    const r = await call("/app");
    expect(r.headers.get("location")).toContain("/auth?error=suspended");
    expect(jar.sessions).toEqual([]);
    expect(await db.account.count({ where: { userId: u.id } })).toBe(0);
  });

  it("a sign-in begun on the site's former address ends there, where its cookie is; a foreign host never gets a visitor", async () => {
    const former = `https://${FORMER_SITE_HOSTS[0]}`, configured = serverEnv().appUrl;
    for (const [site, expected] of [[former, former], ["https://evil.example", configured]]) {
      const email = `addr${Date.now()}${made.length}@example.com`;
      const u = await db.user.create({ data: { email } });
      made.push(u.id);
      google(email, `sub-${u.id}`);
      const r = await call("/app/tokens", site);
      expect(jar.sessions).toContain(u.id);
      expect(r.headers.get("location")).toBe(`${expected}/app/tokens`);
      const asked = vi.mocked(fetch).mock.calls.find(([a]) => String(a).includes("/token"))![1]!.body as URLSearchParams;
      expect(asked.get("redirect_uri")).toBe(`${expected}/api/auth/google/callback`);
    }
  });

  it("an active account signs in, and a bad stored next falls back to /app", async () => {
    const email = `act${Date.now()}@example.com`;
    const u = await db.user.create({ data: { email } });
    made.push(u.id);
    google(email, `sub-${u.id}`);
    const r = await call("//evil.example/x");
    expect(jar.sessions).toEqual([u.id]);
    expect(new URL(r.headers.get("location")!).pathname).toBe("/app");
    expect(new URL(r.headers.get("location")!).host).not.toBe("evil.example");
  });
});
