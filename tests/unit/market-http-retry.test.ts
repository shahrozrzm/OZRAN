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
