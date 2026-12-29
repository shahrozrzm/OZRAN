/**
 * BUG-083: what anyone can send is bounded: body sizes, IPv6 addresses in the counters, one address against one instance,
 * failed sign-ins, browser error reports, pictures in the database.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const db = vi.hoisted(() => ({
  loginEvent: { create: vi.fn(async () => ({})), count: vi.fn(async () => 5) },
  wallet: { findUnique: vi.fn(async () => ({ userId: "owner" })) },
  errorEvent: { findUnique: vi.fn(async () => null), create: vi.fn(async () => ({})), count: vi.fn(async () => 0) },
  upload: { aggregate: vi.fn(async () => ({ _sum: { size: 0 as number | null } })), create: vi.fn(async () => ({})) },
}));
const audit = vi.hoisted(() => vi.fn(async () => {}));
const notify = vi.hoisted(() => vi.fn(async () => null));
const net = vi.hoisted(() => ({ ip: "192.0.2.1" }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/db", () => ({ db }));
vi.mock("@/lib/server/audit", () => ({ audit }));
vi.mock("@/lib/server/notify", () => ({ notify }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => undefined })), headers: vi.fn(async () => new Headers({ "cf-connecting-ip": net.ip })) }));

const { MAX_JSON, readBody } = await import("@/lib/server/read-body");
const { clientIp, ipKey } = await import("@/lib/server/client-ip");
const { parseJson } = await import("@/lib/server/api");
const { API_BUDGET, apiPrelude, fastRpc } = await import("@/lib/server/edge-fast");
const { RPC_MAX_BODY } = await import("@/lib/server/rpc-proxy");
const { __resetRateLimits } = await import("@/lib/server/rate-limit");
const { withinLimit } = await import("@/lib/server/write-limits");
const { recordFailedLogin } = await import("@/lib/server/session");
const { MAX_NEW_REPORTS, recordError } = await import("@/lib/server/errors");
const { DB_STORE_MAX, dbStore } = await import("@/lib/server/storage");

beforeEach(() => { __resetRateLimits(); vi.clearAllMocks(); });
const from = (ip: string) => new Request("https://x.test/api/a", { headers: { "cf-connecting-ip": ip } });

/** A body sent in pieces, without a declared length; `sent` says how many pieces were asked for. */
function chunked(piece: Uint8Array, pieces: number) {
  const sent = { n: 0 };
  const body = new ReadableStream<Uint8Array>({ pull(c) { if (sent.n++ >= pieces) c.close(); else c.enqueue(piece); } }, { highWaterMark: 0 });
  return { sent, init: { method: "POST", body, duplex: "half" } as RequestInit };
}

describe("body size", () => {
  it("reads a normal body, whole characters across pieces included", async () => {
    expect(await readBody(new Request("https://x.test", { method: "POST", body: "{\"a\":\"سلام\"}" }), 100)).toBe("{\"a\":\"سلام\"}");
    const bytes = new TextEncoder().encode("سلام");
    const body = new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(Uint8Array.of(b)); c.close(); } });
    expect(await readBody(new Request("https://x.test", { method: "POST", body, duplex: "half" } as RequestInit), 100)).toBe("سلام");
    expect(await readBody(new Request("https://x.test", { method: "DELETE" }), 100)).toBe("");
  });

  it("refuses a declared size before reading, and an undeclared one as soon as it is too large", async () => {
    const big = new Request("https://x.test", { method: "POST", body: "x", headers: { "content-length": "101" } });
    await expect(readBody(big, 100)).rejects.toMatchObject({ status: 400 });
    expect(big.bodyUsed).toBe(false);
    const { sent, init } = chunked(new Uint8Array(1024), 10_000);
    await expect(readBody(new Request("https://x.test", init), 4096)).rejects.toMatchObject({ status: 400 });
    expect(sent.n).toBeLessThan(10);
  });

  it("applies to every JSON route and to the RPC proxy in the Worker", async () => {
    const { init } = chunked(new Uint8Array(64 * 1024).fill(32), 1000);
    await expect(parseJson(new NextRequest("https://x.test/api/a", init as never), z.any())).rejects.toMatchObject({ status: 400, message: "Request too large" });
    await expect(parseJson(new NextRequest("https://x.test/api/a", { method: "POST", body: "{bad" }), z.any())).rejects.toMatchObject({ message: "Body must be valid JSON" });
    expect(await parseJson(new NextRequest("https://x.test/api/a", { method: "POST", body: "{\"a\":1}" }), z.object({ a: z.number() }))).toEqual({ a: 1 });
    expect(MAX_JSON).toBeLessThan(RPC_MAX_BODY);
    const rpc = new Request("https://x.test/api/rpc/devnet", { ...chunked(new Uint8Array(500_000).fill(32), 100).init, headers: { origin: "https://x.test" } });
    const r = await fastRpc(rpc, new URL(rpc.url), "https://x.test", "id");
    expect("response" in r && r.response.status).toBe(400);
  });
});

describe("counting visitors", () => {
  it("counts one IPv6 connection once, whatever address it picks, and keeps the full address for the record", () => {
    expect(ipKey(from("2001:db8:1:2:aaaa::1"))).toBe(ipKey(from("2001:db8:1:2:bbbb:cccc:dddd:eeee")));
    expect(ipKey(from("2001:db8:1:2::1"))).not.toBe(ipKey(from("2001:db8:1:3::1")));
    expect(ipKey(from("192.0.2.1"))).not.toBe(ipKey(from("192.0.2.2")));
    expect(clientIp(from("2001:db8:1:2:aaaa::1"))).toBe("2001:db8:1:2:aaaa::1");
  });

  it("answers 429 in the Worker beyond the budget of one address, and nobody else is affected", async () => {
    let last = apiPrelude(from("192.0.2.9"), "/api/a");
    for (let i = 1; i < API_BUDGET.limit; i++) last = apiPrelude(from("192.0.2.9"), "/api/a");
    expect("request" in last).toBe(true);
    const over = apiPrelude(from("192.0.2.9"), "/api/a");
    expect("response" in over && over.response.status).toBe(429);
    if ("response" in over) {
      expect(Number(over.response.headers.get("retry-after"))).toBeGreaterThan(0);
      expect((await over.response.json()).error.code).toBe("RATE_LIMITED");
    }
    expect("request" in apiPrelude(from("192.0.2.10"), "/api/a")).toBe(true);
  });

  it("withinLimit says no instead of throwing", async () => {
    expect([await withinLimit("t:1", 2, 60_000), await withinLimit("t:1", 2, 60_000), await withinLimit("t:1", 2, 60_000)]).toEqual([true, true, false]);
  });
});

describe("records anyone can cause", () => {
  it("keeps at most 60 failed sign-ins an hour of one connection, and warns a wallet's owner once a day", async () => {
    for (let i = 0; i < 100; i++) await recordFailedLogin("wallet", "addr", "unknown_nonce");
    expect(db.loginEvent.create).toHaveBeenCalledTimes(60);
    expect(audit).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
    net.ip = "192.0.2.77";
    await recordFailedLogin("wallet", "other", "unknown_nonce");
    expect(db.loginEvent.create).toHaveBeenCalledTimes(61);
  });

  it("stops new kinds of browser reports at the daily bound, never errors of the server", async () => {
    db.errorEvent.count.mockResolvedValue(MAX_NEW_REPORTS);
    await recordError({ source: "client", message: "a" });
    await recordError({ source: "csp", message: "b" });
    expect(db.errorEvent.create).not.toHaveBeenCalled();
    await recordError({ source: "server", message: "c" });
    expect(db.errorEvent.create).toHaveBeenCalledTimes(1);
    db.errorEvent.count.mockResolvedValue(MAX_NEW_REPORTS - 1);
    await recordError({ source: "client", message: "a" });
    expect(db.errorEvent.create).toHaveBeenCalledTimes(2);
  });

  it("keeps pictures from filling the database", async () => {
    const name = `${"a".repeat(32)}.png`, picture = Buffer.alloc(1000);
    db.upload.aggregate.mockResolvedValue({ _sum: { size: null } });
    await dbStore().put(name, picture, "image/png");
    expect(db.upload.create).toHaveBeenCalledTimes(1);
    db.upload.aggregate.mockResolvedValue({ _sum: { size: DB_STORE_MAX - 999 } });
    await expect(dbStore().put(name, picture, "image/png")).rejects.toThrow(/full/);
    expect(db.upload.create).toHaveBeenCalledTimes(1);
  });
});
