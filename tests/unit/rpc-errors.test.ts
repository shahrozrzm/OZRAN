/** F-01: an RPC gateway error page or a non-OK response is an RPC outage (502), and RPC health is marked down. */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const health = vi.hoisted(() => ({ calls: [] as [string, boolean][] }));
vi.mock("@/lib/market/health", () => ({ markHealth: vi.fn((k: string, ok: boolean) => { health.calls.push([k, ok]); }) }));

const { rpc, __setRpcSleep, __resetRpcStats } = await import("@/lib/server/rpc");
__setRpcSleep(async () => {});
afterEach(() => { vi.unstubAllGlobals(); health.calls = []; __resetRpcStats(); });

describe("rpc errors", () => {
  it("an HTML error page becomes a 502 RPC_UNAVAILABLE and marks the RPC down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>502 Bad Gateway</html>", { status: 502, headers: { "content-type": "text/html" } })));
    await expect(rpc("devnet", "getSlot")).rejects.toMatchObject({ status: 502, code: "RPC_UNAVAILABLE" });
    expect(health.calls).toEqual([["solana-rpc", false]]);
  });
  it("a non-OK JSON response without a JSON-RPC error is an outage too", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ message: "overloaded" }, { status: 503 })));
    await expect(rpc("devnet", "getSlot")).rejects.toMatchObject({ status: 502, code: "RPC_UNAVAILABLE" });
  });
  it("a JSON-RPC error stays RPC_ERROR and a result is returned", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "bad params" } })));
    await expect(rpc("devnet", "getSlot")).rejects.toMatchObject({ status: 502, code: "RPC_ERROR" });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ jsonrpc: "2.0", id: 2, result: 42 })));
    expect(await rpc<number>("devnet", "getSlot")).toBe(42);
  });
});
