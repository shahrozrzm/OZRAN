import { afterEach, describe, expect, it, vi } from "vitest";

type Result = { problems: string[]; warnings: string[]; lines: string[] };
const MAIN = "DrQADoZWc6Ddm5riXuedc8e9AxmBd9CFoMN1MxrVuwe5";
const ok = (checks: { key: string; state: string; detail?: string }[]) => ({ ok: true, data: { checks } });
const healthy = [{ key: "database", state: "operational" }, { key: "storage", state: "operational" }, { key: "rpcDevnet", state: "operational" }, { key: "rpcMainnet", state: "operational" }, { key: "dexscreener", state: "down", detail: "rate limited" }];

function stub({ status = healthy, page = 200, treasury = MAIN, balance = 5_000_000, minimum = 329_600 }: { status?: unknown[]; page?: number; treasury?: string; balance?: number; minimum?: number | null } = {}) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("mainnet-beta")) return json({ result: init?.body?.includes("getMinimumBalanceForRentExemption") ? minimum : { value: balance } });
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

  it("goes by the network's present minimum balance, and by the older, higher one when it does not answer (CR-21)", async () => {
    process.env.PLATFORM_FEE_TREASURY = MAIN;
    const unfunded = async (o: Parameters<typeof stub>[0]) => { stub(o); return (await run()).warnings.filter((w) => w.includes("Mainnet treasury holds")); };
    expect(await unfunded({ balance: 400_000 })).toEqual([]);
    expect(await unfunded({ balance: 300_000 })).toEqual([expect.stringContaining("swap fees under 0.0003296 SOL are skipped")]);
    expect(await unfunded({ balance: 400_000, minimum: null })).toEqual([expect.stringContaining("swap fees under 0.00089088 SOL are skipped")]);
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

describe("uptime monitor: Telegram", () => {
  type Mod = { telegramText: (r: { problems: string[] }, before?: string, at?: Date) => string | null; sendTelegram: (t: string, token?: string, chat?: string, waitMs?: number) => Promise<string> };
  const load = () => import("../../scripts/uptime-check.mjs" as string) as Promise<Mod>;
  const TOKEN = "123:not-a-real-token";
  afterEach(() => vi.unstubAllGlobals());

  it("tells about every failed run, once about the recovery, and nothing while all is well", async () => {
    const { telegramText } = await load();
    expect(telegramText({ problems: ["database is down: timeout"] }, "failure")).toMatch(/^🔴 OZRAN: 1 problem\(s\)\n- database is down: timeout\n/);
    expect(telegramText({ problems: [] }, "failure")).toMatch(/^🟢 OZRAN works again/);
    expect(telegramText({ problems: [] }, "success")).toBeNull();
    expect(telegramText({ problems: [] }, "")).toBeNull();
  });

  it("sends nothing without both secrets, and a failure neither throws nor names the token", async () => {
    const { sendTelegram } = await load();
    const fetch = vi.fn(async (): Promise<Response> => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    expect(await sendTelegram("x", TOKEN, "")).toBe("not set");
    expect(await sendTelegram("x", "", "42")).toBe("not set");
    expect(fetch).not.toHaveBeenCalled();
    expect(await sendTelegram("hello", TOKEN, "42")).toBe("sent");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(JSON.parse(String(init.body))).toMatchObject({ chat_id: "42", text: "hello" });
    fetch.mockResolvedValueOnce(new Response("{}", { status: 401 }));
    expect(await sendTelegram("x", TOKEN, "42")).toBe("refused (HTTP 401)");
    expect(fetch).toHaveBeenCalledTimes(2); // a refusal is not repeated
    fetch.mockRejectedValue(Object.assign(new TypeError(`fetch failed: https://api.telegram.org/bot${TOKEN}`), { cause: { code: "ETIMEDOUT" } }));
    expect(await sendTelegram("x", TOKEN, "42", 0)).toBe("failed (TypeError, ETIMEDOUT)");
  });

  it("tries again after a network error or a busy server", async () => {
    const { sendTelegram } = await load();
    const fetch = vi.fn(async (): Promise<Response> => new Response("{}"));
    fetch.mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(new Response("{}", { status: 502 }));
    vi.stubGlobal("fetch", fetch);
    expect(await sendTelegram("site is down", TOKEN, "42", 0)).toBe("sent");
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
