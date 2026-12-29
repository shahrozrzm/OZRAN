/** The browser's reads go to the public endpoint when the configured one does not serve them; a send never does (BUG-136). */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PUBLIC_RPC, forwardRpc } from "@/lib/server/rpc-proxy";

const PRIMARY = "https://rpc.example.test/?api-key=secret-key-123";
const body = (method: string) => JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [] });
const good = (result: unknown) => Response.json({ jsonrpc: "2.0", id: 1, result });
let asked: string[];
const answers = (primary: () => Response, backup: () => Response = () => good("public")) => {
  asked = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => { asked.push(url); return url === PRIMARY ? primary() : backup(); }));
};
const read = async (method = "getBalance") => { const r = await forwardRpc("mainnet", body(method), [method]); return { status: r.status, text: await r.text() }; };

beforeEach(() => { process.env.SOLANA_RPC_MAINNET = PRIMARY; delete process.env.HELIUS_API_KEY; });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.SOLANA_RPC_MAINNET; });

it("asks nobody else when the configured endpoint answers, also when it answers with an RPC error", async () => {
  answers(() => good("primary"));
  expect((await read()).text).toContain("primary");
  answers(() => Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "invalid param" } }));
  expect((await read()).text).toContain("invalid param");
  expect(asked).toEqual([PRIMARY]);
});

it.each([401, 403, 429, 500, 503])("a read refused with %i is answered by the public endpoint", async (status) => {
  answers(() => new Response("no", { status }));
  expect(await read()).toMatchObject({ status: 200, text: expect.stringContaining("public") });
  expect(asked).toEqual([PRIMARY, PUBLIC_RPC.mainnet]);
});

it("so is a read whose connection breaks", async () => {
  answers(() => { throw new TypeError("fetch failed"); });
  expect((await read("simulateTransaction")).text).toContain("public");
});

it("sends a transaction exactly once, to the configured endpoint", async () => {
  answers(() => new Response("no", { status: 503 }));
  expect((await read("sendTransaction")).status).toBe(503);
  expect(asked).toEqual([PRIMARY]);
  answers(() => { throw new TypeError("fetch failed"); });
  await expect(read("sendTransaction")).rejects.toThrow("fetch failed");
  expect(asked).toEqual([PRIMARY]);
  // Also inside a batch.
  answers(() => new Response("no", { status: 503 }));
  await forwardRpc("mainnet", "[]", ["getBalance", "sendTransaction"]);
  expect(asked).toEqual([PRIMARY]);
});

it("keeps the first answer when the public endpoint fails too, without the address of either", async () => {
  answers(() => new Response("busy", { status: 429 }), () => new Response("no", { status: 403 }));
  expect(await read()).toEqual({ status: 429, text: "busy" });
});
