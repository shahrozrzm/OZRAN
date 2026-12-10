import { afterEach, describe, expect, it, vi } from "vitest";

type Result = { problems: string[]; warnings: string[]; lines: string[] };
const MAIN = "DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5";
const ok = (checks: { key: string; state: string; detail?: string }[]) => ({ ok: true, data: { checks } });
const healthy = [{ key: "database", state: "operational" }, { key: "storage", state: "operational" }, { key: "rpcDevnet", state: "operational" }, { key: "rpcMainnet", state: "operational" }, { key: "dexscreener", state: "down", detail: "rate limited" }];

function stub({ status = healthy, page = 200, treasury = MAIN, balance = 5_000_000 }: { status?: unknown[]; page?: number; treasury?: string; balance?: number } = {}) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("mainnet-beta")) return json({ result: { value: balance } });
    if (url.endsWith("/api/status")) return json(ok(status as never));
    if (url.includes("/api/trade/fee")) return json({ ok: true, data: { fee: { bps: 30, treasury }, status: { reason: "ok" } } });
    return new Response("page", { status: page });
  }));
}

async function run(): Promise<Result> {
  const mod = (await import("../../scripts/uptime-check.mjs" as string)) as { runChecks: () => Promise<Result> };
  return mod.runChecks();
}

describe("uptime monitor", () => {
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.PLATFORM_FEE_TREASURY; });

  it("passes when everything is up; a non-critical provider outage is only a warning", async () => {
    process.env.PLATFORM_FEE_TREASURY = MAIN; stub();
    const r = await run();
    expect(r.problems).toEqual([]);
    expect(r.warnings.join()).toContain("dexscreener");
  });

  it("fails when the database is down or a page errors", async () => {
    process.env.PLATFORM_FEE_TREASURY = MAIN;
    stub({ status: healthy.map((c) => c.key === "database" ? { ...c, state: "down", detail: "timeout" } : c), page: 500 });
    const r = await run();
    expect(r.problems.some((p) => p.startsWith("database is down"))).toBe(true);
    expect(r.problems.some((p) => p.includes("HTTP 500"))).toBe(true);
  });

  it("fails when the live fee treasury differs from PLATFORM_FEE_TREASURY, and warns on an unfunded treasury", async () => {
    process.env.PLATFORM_FEE_TREASURY = MAIN;
    stub({ treasury: "Er6D2qSJnEwhyB93H8643j3Qd1Ayu3id8sQZcGyA4n4o", balance: 0 });
    const r = await run();
    expect(r.problems.filter((p) => p.includes("not PLATFORM_FEE_TREASURY"))).toHaveLength(2);
    expect(r.warnings.some((w) => w.includes("treasury holds 0 SOL"))).toBe(true);
  });

  it("fails when the copy executor cannot pay fees, warns when it is low, and ignores it when absent", async () => {
    process.env.PLATFORM_FEE_TREASURY = MAIN;
    stub({ status: [...healthy, { key: "copyExecutorDevnet", state: "down", detail: "1000000" }] });
    let r = await run();
    expect(r.problems.join()).toContain("copyExecutorDevnet: the executor cannot pay fees (0.001 SOL)");
    stub({ status: [...healthy, { key: "copyExecutorDevnet", state: "degraded", detail: "20000000" }] });
    r = await run();
    expect(r.problems).toEqual([]);
    expect(r.warnings.join()).toContain("executor balance is low (0.02 SOL)");
    stub({ status: [...healthy, { key: "copyExecutorDevnet", state: "operational", detail: "900000000" }] });
    r = await run();
    expect(r.problems).toEqual([]);
    expect(r.warnings.join()).not.toContain("copyExecutor");
  });
});
