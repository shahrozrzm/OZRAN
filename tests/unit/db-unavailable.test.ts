import { describe, expect, it, vi } from "vitest";
import { databaseUnavailable } from "@/lib/server/db-unavailable";
import { route } from "@/lib/server/api";
import type { NextRequest } from "next/server";

/** The error production returned on 2026-12-22 (Neon Free allowance used up). */
const quota = new Error("\nInvalid `prisma.$queryRaw()` invocation:\n\n\nRaw query failed. Code: `53000`. Message: `Your account or project has exceeded the quota. Upgrade your plan to increase limits.`");

describe("databaseUnavailable", () => {
  it("recognises a used-up allowance and lost connections", () => {
    expect(databaseUnavailable(quota)).toBe("quota");
    expect(databaseUnavailable(new Error("Can't reach database server at `x:5432`"))).toBe("unreachable");
    expect(databaseUnavailable(Object.assign(new Error("Timed out"), { code: "P2024" }))).toBe("unreachable");
    expect(databaseUnavailable(new Error("Raw query failed. Code: `57P01`. Message: `terminating connection`"))).toBe("unreachable");
  });

  it("recognises a database that did not wake in time (BUG-148, production 2026-12-28)", () => {
    const asleep = new Error("\nInvalid `prisma.webhookDelivery.findMany()` invocation:\n\n\nDatabase error. Code: `58000`. Message: `Timed out while creating a new server connection.`");
    expect(databaseUnavailable(asleep)).toBe("unreachable");
  });

  it("leaves ordinary errors alone", () => {
    expect(databaseUnavailable(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }))).toBeNull();
    expect(databaseUnavailable(new Error("Raw query failed. Code: `42P01`. Message: `relation does not exist`"))).toBeNull();
    expect(databaseUnavailable(new Error("jupiter is unavailable (rate limited)"))).toBeNull();
    expect(databaseUnavailable("text")).toBeNull();
  });

  it("an API route answers 503 with a clear message and no internals", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await route(async () => { throw quota; })({ method: "GET", headers: new Headers(), nextUrl: { pathname: "/api/x", origin: "http://x" } } as unknown as NextRequest, { params: Promise.resolve({}) });
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("60");
    const text = await res.text();
    expect(JSON.parse(text).error.code).toBe("DATABASE_UNAVAILABLE");
    expect(text).not.toMatch(/prisma|quota|53000/i);
  });
});
