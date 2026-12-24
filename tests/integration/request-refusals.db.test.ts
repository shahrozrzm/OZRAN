/**
 * What the database refuses because of the request is not a server error (BUG-033): a NUL character in an address, two
 * writes of the same new row at once, a body that is `null`.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
const url = process.env.DATABASE_URL ?? fromEnvFile;
if (url) process.env.DATABASE_URL = url;

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
const recordError = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/server/errors", () => ({ recordError }));
const who = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/server/session", () => {
  const ctx = async () => ({ user: { id: who.id, status: "ACTIVE" }, permissions: [] });
  return { requireUser: vi.fn(ctx), requireActiveUser: vi.fn(ctx) };
});

const req = (path: string, method = "GET", body?: unknown) =>
  new NextRequest(`http://localhost${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", origin: "http://localhost" } });
const ctx = (id?: string) => ({ params: Promise.resolve((id === undefined ? {} : { id }) as { id: string }) });
const statuses = async (n: number, f: (i: number) => Promise<Response>) => (await Promise.all(Array.from({ length: n }, (_, i) => f(i)))).map((r) => r.status);

describe.skipIf(!url)("requests the database refuses", async () => {
  const { db } = await import("@/lib/server/db");
  beforeAll(async () => { who.id = (await db.user.create({ data: { email: `request-refusals-${Date.now()}@example.invalid` } })).id; });
  afterAll(async () => { await db.user.delete({ where: { id: who.id } }); });

  it("a NUL character is a 400 and is not recorded as a server error", async () => {
    const ticket = await import("@/app/api/support/tickets/[id]/route");
    const history = await import("@/app/api/trade/history/route");
    expect((await ticket.GET(req("/api/support/tickets/x"), ctx("a\u0000b"))).status).toBe(400);
    expect((await history.GET(req("/api/trade/history?mint=%00"), ctx())).status).toBe(400);
    expect(recordError).not.toHaveBeenCalled();
  });

  it("a new user's first requests may arrive together", async () => {
    const lists = await import("@/app/api/watchlists/route");
    const items = await import("@/app/api/watchlists/[id]/items/route");
    const settings = await import("@/app/api/me/settings/route");
    const assetId = "So11111111111111111111111111111111111111112";
    expect(new Set(await statuses(8, () => items.POST(req("/api/watchlists/favorites/items", "POST", { assetId }), ctx("favorites"))))).toEqual(new Set([200]));
    expect(new Set(await statuses(8, () => settings.GET(req("/api/me/settings"), ctx())))).toEqual(new Set([200]));
    await db.watchlist.deleteMany({ where: { userId: who.id } });
    expect(new Set(await statuses(8, () => lists.GET(req("/api/watchlists"), ctx())))).toEqual(new Set([200]));
    expect(await db.watchlist.count({ where: { userId: who.id } })).toBe(1);
  });

  it("the same new watchlist twice at once: one is made, the others are told", async () => {
    const lists = await import("@/app/api/watchlists/route");
    const s = await statuses(6, () => lists.POST(req("/api/watchlists", "POST", { name: "race" }), ctx()));
    expect(s.filter((x) => x === 201)).toHaveLength(1);
    expect(s.filter((x) => x === 409)).toHaveLength(5);
  });

  it("a body of null is a 400", async () => {
    const { POST } = await import("@/app/api/copy-trade/automation/route");
    expect((await POST(req("/api/copy-trade/automation", "POST", null), ctx())).status).toBe(400);
  });
});
