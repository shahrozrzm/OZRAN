/**
 * The Worker's startup warm-up (BUG-002): worker.ts sends GETs carrying WORKER_WARMUP_REQUEST_ID through Next.js
 * while the Worker starts. route() and /api/health must answer them with an empty 204 without running the handler
 * (global scope allows no I/O, timers or streams), only inside the startup window, and behave as before otherwise:
 * a client that sends the same header gets the normal handler.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { route } from "@/lib/server/api";
import { isWorkerWarmup, requestIdFor, REQUEST_ID_HEADER, setWorkerWarmup, WORKER_WARMUP_REQUEST_ID, workerWarmupResult } from "@/lib/request-id";

const ctx = { params: Promise.resolve({}) };
const req = (method: string, id?: string) =>
  new NextRequest("http://localhost/api/x", { method, headers: id ? { [REQUEST_ID_HEADER]: id, origin: "http://localhost" } : { origin: "http://localhost" } });

afterEach(() => setWorkerWarmup(false));

describe("route(): startup warm-up", () => {
  it("answers the warm-up GET with an empty 204 inside the startup window, without running the handler", async () => {
    setWorkerWarmup(true);
    const handler = vi.fn(async () => Response.json({ ok: true }));
    const res = await route(handler)(req("GET", WORKER_WARMUP_REQUEST_ID), ctx);
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
    expect(handler).not.toHaveBeenCalled();
  });

  it("runs the handler for a client that sends the warm-up id (outside the window)", async () => {
    const handler = vi.fn(async () => Response.json({ ok: true }));
    const res = await route(handler)(req("GET", WORKER_WARMUP_REQUEST_ID), ctx);
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
    // The reserved id is never echoed: the client gets a fresh one.
    expect(res.headers.get(REQUEST_ID_HEADER)).not.toBe(WORKER_WARMUP_REQUEST_ID);
  });

  it("runs the handler for other ids, no id, and a POST with the warm-up id, even inside the window", async () => {
    setWorkerWarmup(true);
    const handler = vi.fn(async () => Response.json({ ok: true }));
    expect((await route(handler)(req("GET", "some-other-id-123"), ctx)).status).toBe(200);
    expect((await route(handler)(req("GET"), ctx)).status).toBe(200);
    expect((await route(handler)(req("POST", WORKER_WARMUP_REQUEST_ID), ctx)).status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it("reserves the warm-up id and records the outcome when the window closes", () => {
    expect(requestIdFor(WORKER_WARMUP_REQUEST_ID)).not.toBe(WORKER_WARMUP_REQUEST_ID);
    expect(requestIdFor("some-other-id-123")).toBe("some-other-id-123");
    setWorkerWarmup(true);
    expect(isWorkerWarmup({ method: "GET", headers: new Headers({ [REQUEST_ID_HEADER]: WORKER_WARMUP_REQUEST_ID }) })).toBe(true);
    setWorkerWarmup(false, "5/5");
    expect(isWorkerWarmup({ method: "GET", headers: new Headers({ [REQUEST_ID_HEADER]: WORKER_WARMUP_REQUEST_ID }) })).toBe(false);
    expect(workerWarmupResult()).toBe("5/5");
  });
});

describe("/api/health: startup warm-up", () => {
  it("answers the warm-up GET with an empty 204 only inside the window, and reports the outcome", async () => {
    // The route imports the database client; liveness never queries it, so no server is needed.
    process.env.DATABASE_URL ??= "postgresql://unused:unused@127.0.0.1:1/unused";
    const { GET } = await import("@/app/api/health/route");
    const warmReq = () => new NextRequest("http://localhost/api/health", { headers: { [REQUEST_ID_HEADER]: WORKER_WARMUP_REQUEST_ID } });
    setWorkerWarmup(true);
    const warm = await GET(warmReq());
    expect(warm.status).toBe(204);
    expect(warm.body).toBeNull();
    setWorkerWarmup(false, "5/5");
    const outside = await GET(warmReq());
    expect(outside.status).toBe(200);
    const body = await outside.json();
    expect(body.status).toBe("live");
    expect(body.warmup).toBe("5/5");
    expect(body.requestId).not.toBe(WORKER_WARMUP_REQUEST_ID);
  });
});
