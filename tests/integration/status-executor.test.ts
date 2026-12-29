/**
 * /api/status lists the copy-trading executor's balance only while automation is on (stage A3).
 * Every dependency is mocked: nothing touches a network or a database.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Keypair } from "@solana/web3.js";

const chain = vi.hoisted(() => ({ balance: 0 }));
vi.mock("@/lib/server/rpc", () => ({ rpc: vi.fn(async (_n: string, method: string) => (method === "getBalance" ? { value: chain.balance } : 1)) }));
vi.mock("@/lib/server/db", () => ({ db: { $queryRaw: vi.fn(async () => 1) } }));
vi.mock("@/lib/server/storage", () => ({ uploadStore: () => ({ get: async () => null }) }));
vi.mock("@/lib/server/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));
vi.mock("@/lib/market/cache", () => ({ cached: (_k: string, _ms: number, fn: () => unknown) => fn() }));
vi.mock("@/lib/market", () => ({ getPrices: async () => ({ So11111111111111111111111111111111111111112: 1 }), getPairs: async () => ({ pairs: [1] }), getTokensByIds: async () => [1] }));

const saved = { n: process.env.COPY_AUTOMATION_NETWORKS, k: process.env.SWIG_EXECUTOR_KEY };
afterEach(() => {
  if (saved.n === undefined) delete process.env.COPY_AUTOMATION_NETWORKS; else process.env.COPY_AUTOMATION_NETWORKS = saved.n;
  if (saved.k === undefined) delete process.env.SWIG_EXECUTOR_KEY; else process.env.SWIG_EXECUTOR_KEY = saved.k;
});

async function checks() {
  const { GET } = await import("@/app/api/status/route");
  const r = await GET(new NextRequest("http://localhost/api/status"), { params: Promise.resolve({}) });
  return ((await r.json()).data.checks as { key: string; state: string; detail?: string }[]);
}

describe("status: copy executor balance", () => {
  it("is absent while automation is off", async () => {
    delete process.env.COPY_AUTOMATION_NETWORKS; delete process.env.SWIG_EXECUTOR_KEY;
    expect((await checks()).some((c) => c.key.startsWith("copyExecutor"))).toBe(false);
  });
  it("reports the Devnet executor balance and its state while automation is on", async () => {
    process.env.COPY_AUTOMATION_NETWORKS = "devnet";
    process.env.SWIG_EXECUTOR_KEY = JSON.stringify(Array.from(Keypair.generate().secretKey));
    chain.balance = 1_000_000;
    expect((await checks()).find((c) => c.key === "copyExecutorDevnet")).toMatchObject({ state: "down", detail: "1000000" });
    chain.balance = 2_000_000_000;
    expect((await checks()).find((c) => c.key === "copyExecutorDevnet")).toMatchObject({ state: "operational" });
    expect((await checks()).some((c) => c.key === "copyExecutorMainnet")).toBe(false);
  });
  it("says the key is malformed when automation is on but the key does not parse", async () => {
    process.env.COPY_AUTOMATION_NETWORKS = "devnet";
    process.env.SWIG_EXECUTOR_KEY = "not-a-key";
    const c = (await checks()).find((x) => x.key === "copyExecutorDevnet");
    expect(c).toMatchObject({ state: "down", detail: "executor key missing or not a JSON array of 64 numbers" });
    expect(JSON.stringify(c)).not.toContain("not-a-key");
  });
});
