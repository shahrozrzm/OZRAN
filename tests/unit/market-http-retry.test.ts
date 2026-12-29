import { afterEach, describe, expect, it, vi } from "vitest";
import { ProviderError, __setRetryPause, fetchJson } from "@/lib/market/http";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

afterEach(() => { vi.unstubAllGlobals(); __setRetryPause(null); });

describe("fetchJson: one retry on a provider rate limit (BUG-019)", () => {
  it("a rate-limited GET is tried once more and returns the second answer", async () => {
    const pauses: number[] = [];
    __setRetryPause(async (ms) => { pauses.push(ms); });
    const f = vi.fn().mockResolvedValueOnce(json(429, { message: "slow down" })).mockResolvedValueOnce(json(200, [{ id: "x" }]));
    vi.stubGlobal("fetch", f);
    await expect(fetchJson("jupiter", "https://lite-api.jup.ag/tokens/v2/search?query=qz")).resolves.toEqual([{ id: "x" }]);
    expect(f).toHaveBeenCalledTimes(2);
    expect(pauses).toHaveLength(1);
    expect(pauses[0]).toBeGreaterThanOrEqual(500);
    expect(pauses[0]).toBeLessThan(900);
  });

  it("only once: a second 429 is reported as rate limited", async () => {
    __setRetryPause(async () => {});
    const f = vi.fn().mockImplementation(async () => json(429, {}));
    vi.stubGlobal("fetch", f);
    const err = await fetchJson("jupiter", "https://lite-api.jup.ag/x").catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).status).toBe(429);
    expect((err as ProviderError).message).toBe("rate limited");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("a POST is never repeated (it may send a transaction or create an order)", async () => {
    __setRetryPause(async () => {});
    const f = vi.fn().mockImplementation(async () => json(429, {}));
    vi.stubGlobal("fetch", f);
    await expect(fetchJson("jupiter", "https://lite-api.jup.ag/trigger/v1/execute", { method: "POST", body: "{}" })).rejects.toBeInstanceOf(ProviderError);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("uses Retry-After when it is 2 s or less", async () => {
    const pauses: number[] = [];
    __setRetryPause(async (ms) => { pauses.push(ms); });
    const f = vi.fn().mockResolvedValueOnce(json(429, {}, { "retry-after": "1" })).mockResolvedValueOnce(json(200, { ok: 1 }));
    vi.stubGlobal("fetch", f);
    await fetchJson("dexscreener", "https://api.dexscreener.com/x");
    expect(pauses).toEqual([1000]);
  });

  it("other errors are not retried", async () => {
    __setRetryPause(async () => {});
    const f = vi.fn().mockImplementation(async () => json(503, {}));
    vi.stubGlobal("fetch", f);
    await expect(fetchJson("jupiter", "https://lite-api.jup.ag/x")).rejects.toMatchObject({ status: 503 });
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("fetchJson: a Jupiter key that does not help never closes swaps", () => {
  const keyed = (path: string, init: RequestInit = {}) => fetchJson("jupiter", `https://api.jup.ag/${path}`, { ...init, headers: { "x-api-key": "not-a-real-key" } });
  const seen = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map(([u, i]) => [new URL(u as string).host, new Headers((i as RequestInit).headers).has("x-api-key")]);
  const POST = { method: "POST", body: "{}" };

  it("uses the key alone when it works", async () => {
    const f = vi.fn().mockResolvedValue(json(200, { ok: 1 }));
    vi.stubGlobal("fetch", f);
    await keyed("swap/v1/quote?a=1");
    expect(seen(f)).toEqual([["api.jup.ag", true]]);
    expect(new Headers((f.mock.calls[0][1] as RequestInit).headers).get("accept")).toBe("application/json");
  });

  it.each([401, 403])("a refused key (%i): the same request without the key, for every kind of request", async (status) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const [path, init] of [["swap/v1/quote?a=1", {}], ["swap/v1/swap", POST], ["trigger/v1/createOrder", POST], ["trigger/v1/execute", POST], ["recurring/v1/execute", POST]] as const) {
      const f = vi.fn().mockResolvedValueOnce(json(status, {})).mockResolvedValueOnce(json(200, { ok: 1 }));
      vi.stubGlobal("fetch", f);
      await expect(keyed(path, init)).resolves.toEqual({ ok: 1 });
      expect(seen(f)).toEqual([["api.jup.ag", true], ["lite-api.jup.ag", false]]);
      expect(f.mock.calls[1][0]).toBe(`https://lite-api.jup.ag/${path}`);
      expect((f.mock.calls[1][1] as RequestInit).body).toBe((init as RequestInit).body);
    }
    expect(JSON.stringify(warn.mock.calls)).not.toContain("not-a-real-key");
    warn.mockRestore();
  });

  it("an allowance that is used up (429): reads and building a swap go on without the key, with the usual one retry", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    __setRetryPause(async () => {});
    const f = vi.fn().mockResolvedValueOnce(json(429, {})).mockResolvedValueOnce(json(429, {})).mockResolvedValueOnce(json(200, { ok: 1 }));
    vi.stubGlobal("fetch", f);
    await expect(keyed("price/v3?ids=x")).resolves.toEqual({ ok: 1 });
    expect(seen(f)).toEqual([["api.jup.ag", true], ["lite-api.jup.ag", false], ["lite-api.jup.ag", false]]);
    const g = vi.fn().mockResolvedValueOnce(json(429, {})).mockResolvedValueOnce(json(200, { ok: 1 }));
    vi.stubGlobal("fetch", g);
    await expect(keyed("swap/v1/swap", POST)).resolves.toEqual({ ok: 1 });
    expect(g).toHaveBeenCalledTimes(2);
  });

  it("an order is never sent a second time on a 429, and ends when the keyless address refuses too", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const path of ["trigger/v1/createOrder", "trigger/v1/execute", "recurring/v1/execute"]) {
      const f = vi.fn().mockImplementation(async () => json(429, {}));
      vi.stubGlobal("fetch", f);
      await expect(keyed(path, POST)).rejects.toMatchObject({ status: 429 });
      expect(f).toHaveBeenCalledTimes(1);
    }
    const f = vi.fn().mockImplementation(async () => json(401, {}));
    vi.stubGlobal("fetch", f);
    await expect(keyed("swap/v1/quote")).rejects.toMatchObject({ status: 401 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("other answers of Jupiter (400, no route) are not asked again", async () => {
    const f = vi.fn().mockImplementation(async () => json(400, { error: "No route" }));
    vi.stubGlobal("fetch", f);
    await expect(keyed("swap/v1/quote")).rejects.toMatchObject({ status: 400, message: "No route" });
    expect(f).toHaveBeenCalledTimes(1);
  });
});
