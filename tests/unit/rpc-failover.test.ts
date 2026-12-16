/** RPC retries, failover, circuit breaker and the no-duplicate-send rule. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/market/health", () => ({ markHealth: vi.fn() }));

const { rpc, rpcStats, rpcEndpoints, backoffMs, PUBLIC_RPC, __setRpcSleep, __resetRpcStats } = await import("@/lib/server/rpc");
const sleeps: number[] = [];
__setRpcSleep(async (ms) => { sleeps.push(ms); });

const PRIMARY = "https://rpc.example.test/?api-key=secret-key-123";
const ok = (result: unknown) => Response.json({ jsonrpc: "2.0", id: 1, result });
const bodyMethod = (init?: RequestInit) => JSON.parse(String(init?.body)).method as string;

beforeEach(() => { process.env.SOLANA_RPC_DEVNET = PRIMARY; delete process.env.HELIUS_API_KEY; sleeps.length = 0; __resetRpcStats(); });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.SOLANA_RPC_DEVNET; });

describe("rpc failover", () => {
  it("lists the configured endpoint first and the public one as fallback", () => {
    expect(rpcEndpoints("devnet")).toEqual([{ label: "primary", url: PRIMARY }, { label: "public", url: PUBLIC_RPC.devnet }]);
    delete process.env.SOLANA_RPC_DEVNET;
    expect(rpcEndpoints("devnet")).toEqual([{ label: "public", url: PUBLIC_RPC.devnet }]);
  });

  it("retries a read with backoff, then fails over to the public endpoint", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); return url === PRIMARY ? new Response("busy", { status: 503 }) : ok(7); }));
    expect(await rpc<number>("devnet", "getSlot")).toBe(7);
    expect(calls).toEqual([PRIMARY, PRIMARY, PUBLIC_RPC.devnet]);
    expect(sleeps).toHaveLength(2);
    const s = rpcStats();
    expect(s.find((x) => x.label === "primary")).toMatchObject({ ok: 0, fail: 2 });
    expect(s.find((x) => x.label === "public")).toMatchObject({ ok: 1, fail: 0 });
    expect(JSON.stringify(s)).not.toContain("secret-key-123"); // labels only, never URLs
  });

  it("sends a transaction exactly once, to the configured endpoint, even when it fails", async () => {
    const f = vi.fn<(url: string) => Promise<Response>>(async () => new Response("bad gateway", { status: 502 }));
    vi.stubGlobal("fetch", f);
    await expect(rpc("devnet", "sendTransaction", ["AQ=="])).rejects.toMatchObject({ code: "RPC_UNAVAILABLE" });
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe(PRIMARY);
    expect(sleeps).toHaveLength(0);
  });

  it("does not retry a JSON-RPC error: the node answered", async () => {
    const f = vi.fn(async () => Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "invalid param" } }));
    vi.stubGlobal("fetch", f);
    await expect(rpc("devnet", "getAccountInfo", ["x"])).rejects.toMatchObject({ code: "RPC_ERROR", message: "invalid param" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("reports a rate limit when every attempt was rate limited", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 429 })));
    await expect(rpc("devnet", "getSlot")).rejects.toMatchObject({ code: "RPC_RATE_LIMITED" });
  });

  it("opens the circuit after 5 failures and skips that endpoint for a while", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => { calls.push(`${url === PRIMARY ? "P" : "Q"}:${bodyMethod(init)}`); return url === PRIMARY ? new Response("", { status: 500 }) : ok(1); }));
    for (let i = 0; i < 3; i++) await rpc("devnet", "getSlot"); // 6 primary failures
    expect(rpcStats().find((x) => x.label === "primary")?.circuitOpen).toBe(true);
    calls.length = 0;
    await rpc("devnet", "getSlot");
    expect(calls).toEqual(["Q:getSlot"]); // primary skipped while open
  });

  it("backs off exponentially with jitter", () => {
    expect(backoffMs(1, () => 0)).toBe(125);
    expect(backoffMs(1, () => 1)).toBe(375);
    expect(backoffMs(2, () => 0.5)).toBe(750);
  });

  // BUG-001: redirect: "error" works in Node but Cloudflare Workers throw on it, which broke every
  // server-side RPC call in production while all tests passed.
  it("works with a fetch that rejects redirect: \"error\" like Cloudflare Workers", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.redirect === "error") throw new TypeError('Invalid redirect value. Use "follow" or "manual".');
      return ok(42);
    }));
    expect(await rpc<number>("devnet", "getSlot")).toBe(42);
  });

  it("does not follow a redirect; treats it as an outage and fails over", async () => {
    const calls: { url: string; redirect?: RequestRedirect }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, redirect: init?.redirect });
      return url === PRIMARY ? new Response(null, { status: 302, headers: { location: "https://evil.example.test/" } }) : ok(9);
    }));
    expect(await rpc<number>("devnet", "getSlot")).toBe(9);
    expect(calls.every((c) => c.redirect === "manual")).toBe(true);
    expect(calls.some((c) => c.url.includes("evil"))).toBe(false);
    expect(rpcStats().find((x) => x.label === "primary")?.lastError).toBe("redirected (HTTP 302)");
  });
});
