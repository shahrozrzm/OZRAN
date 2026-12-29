/**
 * BUG-002 option 7: GET /api/health (liveness) answered by the Worker entry without Next.js (fastHealth in
 * src/lib/server/edge-fast.ts). It must return what the Next.js route returns, and leave every other request alone.
 */
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fastHealth } from "@/lib/server/edge-fast";
import { REQUEST_ID_HEADER } from "@/lib/request-id";

const info = { build: "27d920dca049", mainnetEnabled: false };
const RID = "6f0c2a8e-3b7d-4c1e-9a52-1d4b7e9c0f31"; // a well-formed id, which both paths keep
const call = (url: string, init?: RequestInit, i: unknown = info) => {
  const req = new Request(url, init);
  return fastHealth(req, new URL(req.url), RID, i as never);
};

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("fastHealth", () => {
  it("answers a plain GET with the liveness JSON, no-store, the request id and the security headers", async () => {
    const res = call("https://ozran.example/api/health")!;
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get(REQUEST_ID_HEADER)).toBe(RID);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, status: "live", service: "ozran-web", build: "27d920dca049", mainnetEnabled: false, requestId: RID });
    expect(Object.keys(body)).toEqual(["ok", "status", "service", "build", "mainnetEnabled", "time", "requestId"]);
    expect(Number.isNaN(Date.parse(body.time))).toBe(false);
  });

  it("keeps other query parameters on the fast path, as the route does", async () => {
    expect((await call("https://ozran.example/api/health?x=1")!.json()).status).toBe("live");
  });

  it("leaves readiness, other methods, other paths and missing build facts to the Next.js route", () => {
    expect(call("https://ozran.example/api/health?ready=1")).toBeNull();
    expect(call("https://ozran.example/api/health?ready")).toBeNull();
    expect(call("https://ozran.example/api/health", { method: "HEAD" })).toBeNull();
    expect(call("https://ozran.example/api/health", { method: "POST", body: "{}" })).toBeNull();
    expect(call("https://ozran.example/api/health/")).toBeNull();
    expect(call("https://ozran.example/api/healthz")).toBeNull();
    expect(call("https://ozran.example/api/status")).toBeNull();
    expect(call("https://ozran.example/api/health", undefined, null)).toBeNull(); // build file missing or unreadable
    expect(call("https://ozran.example/api/health", undefined, { build: 1, mainnetEnabled: false })).toBeNull();
    expect(call("https://ozran.example/api/health", undefined, { build: "x", mainnetEnabled: "false" })).toBeNull();
  });

  it("returns the same fields and values as the Next.js route, given the same build environment", async () => {
    vi.stubEnv("NEXT_PUBLIC_BUILD_SHA", "27d920dca049cc2a1b1e5a2b8f0b6a2f6f1c9e11");
    vi.stubEnv("NEXT_PUBLIC_ENABLE_MAINNET", "false");
    vi.stubEnv("DATABASE_URL", "postgresql://unused:unused@localhost:5432/unused"); // the liveness answer makes no query
    const { GET } = await import("@/app/api/health/route");
    const routeRes = await GET(new NextRequest("https://ozran.example/api/health", { headers: { [REQUEST_ID_HEADER]: RID } }));
    const routeBody = await routeRes.json();
    // The same expressions the build script uses to write ozran-build.json.
    const facts = { build: process.env.NEXT_PUBLIC_BUILD_SHA!.slice(0, 12) || "dev", mainnetEnabled: process.env.NEXT_PUBLIC_ENABLE_MAINNET === "true" };
    const fastBody = await call("https://ozran.example/api/health", undefined, facts)!.json();
    const strip = (b: Record<string, unknown>) => Object.fromEntries(Object.entries(b).filter(([k]) => k !== "time"));
    expect(Object.keys(fastBody)).toEqual(Object.keys(routeBody));
    expect(strip(fastBody)).toEqual(strip(routeBody));
    expect(routeRes.headers.get("cache-control")).toBe("no-store");
  });
});
