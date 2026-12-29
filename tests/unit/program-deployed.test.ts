import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({ impl: (async () => ({ value: null })) as (...a: unknown[]) => Promise<unknown> }));
vi.mock("@/lib/server/rpc", () => ({ rpc: (...a: unknown[]) => rpc.impl(...a) }));

/** Each case loads a fresh module so neither the 60 s cache nor the last known value carries over. */
async function load() {
  vi.resetModules();
  return import("@/lib/server/launchpad-sale");
}

describe("launchpad program deployment status", () => {
  beforeEach(() => { rpc.impl = async () => ({ value: null }); });

  it("an RPC error is 'unknown' (null), never 'not deployed'", async () => {
    rpc.impl = async () => { throw new Error("429 Too Many Requests"); };
    const { programDeployedOrUnknown } = await load();
    expect(await programDeployedOrUnknown("devnet")).toBeNull();
  });

  it("reports true for an executable program account and false when the account is missing", async () => {
    rpc.impl = async () => ({ value: { executable: true, owner: "BPFLoaderUpgradeab1e11111111111111111111111", data: ["", "base64"] } });
    expect(await (await load()).programDeployedOrUnknown("devnet")).toBe(true);
    rpc.impl = async () => ({ value: null });
    expect(await (await load()).programDeployedOrUnknown("devnet")).toBe(false);
  });

  it("after a successful read, a later RPC error keeps the last known value", async () => {
    vi.useFakeTimers();
    try {
      rpc.impl = async () => ({ value: { executable: true, owner: "x", data: ["", "base64"] } });
      const m = await load();
      expect(await m.programDeployedOrUnknown("devnet")).toBe(true);
      vi.advanceTimersByTime(120_000); // past the 60 s cache
      rpc.impl = async () => { throw new Error("timeout"); };
      expect(await m.programDeployedOrUnknown("devnet")).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});

vi.mock("@/lib/server/fees", () => ({ getFee: async () => ({ configured: false, bps: 0, treasury: null }) }));
vi.mock("@/lib/server/curve-migrator", () => ({ crankAllowed: () => false, crankKeypair: () => null }));

describe("create-curve config route", () => {
  it("answers deployed: null when the RPC fails, so the page does not claim the program is missing", async () => {
    rpc.impl = async () => { throw new Error("429 Too Many Requests"); };
    vi.resetModules();
    const { GET } = await import("@/app/api/launchpad/curve-config/route");
    const { NextRequest } = await import("next/server");
    const res = await GET(new NextRequest("http://localhost/api/launchpad/curve-config?network=devnet"), { params: Promise.resolve({}) } as never);
    expect(res.status).toBe(200);
    expect((await res.json()).data.deployed).toBeNull();
  });
});
