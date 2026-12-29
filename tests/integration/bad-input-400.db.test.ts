/** F-11 / F-12: malformed input is a 400, never a 500: an invalid `?before` date, and a malformed %-escape in a path. */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/server/session", () => ({ requireUser: vi.fn(async () => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
vi.mock("@/lib/server/errors", () => ({ recordError: vi.fn(async () => {}) }));

const fromEnvFile = existsSync(".env") ? /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1] : undefined;
process.env.DATABASE_URL ??= fromEnvFile ?? "postgresql://unused@localhost:1/unused"; // the 400 comes before any query

describe("bad input is a 400", () => {
  it("notifications: before=not-a-date", async () => {
    const { GET } = await import("@/app/api/notifications/route");
    const r = await GET(new NextRequest("http://localhost/api/notifications?before=not-a-date"), { params: Promise.resolve({}) });
    expect(r.status).toBe(400);
  });
  it("market chart and token: a malformed escape in the id", async () => {
    const chart = await import("@/app/api/market/chart/[id]/route");
    const token = await import("@/app/api/market/token/[id]/route");
    const ctx = { params: Promise.resolve({ id: "%E0%A4%A" }) };
    expect((await chart.GET(new NextRequest("http://localhost/api/market/chart/%E0%A4%A?tf=1h"), ctx)).status).toBe(400);
    expect((await token.GET(new NextRequest("http://localhost/api/market/token/%E0%A4%A"), { params: Promise.resolve({ id: "%E0%A4%A" }) })).status).toBe(400);
  });
});
