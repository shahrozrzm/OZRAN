/**
 * The Worker's startup warm-up (BUG-002): worker.ts sends GETs carrying WORKER_WARMUP_REQUEST_ID through Next.js
 * while the Worker starts. route() and /api/health must answer them with an empty 204 without running the handler
 * (global scope allows no I/O, timers or streams), and must behave as before for every other request.
 */
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { route } from "@/lib/server/api";
import { REQUEST_ID_HEADER, WORKER_WARMUP_REQUEST_ID } from "@/lib/request-id";

const ctx = { params: Promise.resolve({}) };
const req = (method: string, id?: string) =>
  new NextRequest("http://localhost/api/x", { method, headers: id ? { [REQUEST_ID_HEADER]: id, origin: "http://localhost" } : { origin: "http://localhost" } });

describe("route(): startup warm-up", () => {
  it("answers the warm-up GET with an empty 204 and does not run the handler", async () => {
    const handler = vi.fn(async () => Response.json({ ok: true }));
    const res = await route(handler)(req("GET", WORKER_WARMUP_REQUEST_ID), ctx);
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
    expect(handler).not.toHaveBeenCalled();
  });

  it("runs the handler for other request ids, and for a POST that carries the warm-up id", async () => {
    const handler = vi.fn(async () => Response.json({ ok: true }));
    expect((await route(handler)(req("GET", "some-other-id-123"), ctx)).status).toBe(200);
    expect((await route(handler)(req("GET"), ctx)).status).toBe(200);
    expect((await route(handler)(req("POST", WORKER_WARMUP_REQUEST_ID), ctx)).status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(3);
  });
});

describe("/api/health: startup warm-up", () => {
  it("answers the warm-up GET with an empty 204 and the normal check otherwise", async () => {
    // The route imports the database client; liveness never queries it, so no server is needed.
    process.env.DATABASE_URL ??= "postgresql://unused:unused@127.0.0.1:1/unused";
    const { GET } = await import("@/app/api/health/route");
    const warm = await GET(new NextRequest("http://localhost/api/health", { headers: { [REQUEST_ID_HEADER]: WORKER_WARMUP_REQUEST_ID } }));
    expect(warm.status).toBe(204);
    expect(warm.body).toBeNull();
    const live = await GET(new NextRequest("http://localhost/api/health"));
    expect(live.status).toBe(200);
    expect((await live.json()).status).toBe("live");
  });
});
