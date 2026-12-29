import { afterEach, describe, expect, it, vi } from "vitest";
import { __clearCache, __setHeartbeatTimer, __setInflightScope, cached, sharedCached } from "@/lib/market/cache";

/** A stand-in for Cloudflare's caches.default: a Map of URL -> body. */
function fakeEdge() {
  const m = new Map<string, string>();
  const c = {
    match: async (u: string) => (m.has(u) ? new Response(m.get(u)) : undefined),
    put: async (u: string, r: Response) => { m.set(u, await r.text()); },
  };
  (globalThis as { caches?: unknown }).caches = { default: c };
  return m;
}

afterEach(() => { __clearCache(); __setInflightScope(null); __setHeartbeatTimer(null); delete (globalThis as { caches?: unknown }).caches; vi.useRealTimers(); });

describe("market cache", () => {
  it("de-duplicates and serves the local value within the TTL", async () => {
    const fn = vi.fn(async () => 1);
    expect(await cached("a", 1000, fn)).toBe(1);
    expect(await cached("a", 1000, fn)).toBe(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("shared: a second instance (empty local cache) reads the edge copy instead of the upstream", async () => {
    const edge = fakeEdge();
    await sharedCached("k", 60_000, async () => ({ n: 1 }));
    await new Promise((r) => setTimeout(r, 0));
    expect(edge.size).toBe(1);
    __clearCache(); // another Worker instance
    const upstream = vi.fn(async () => ({ n: 2 }));
    expect(await sharedCached("k", 60_000, upstream)).toEqual({ n: 1 });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("shared: when the upstream fails after expiry, the last good edge value is served", async () => {
    fakeEdge();
    vi.useFakeTimers({ toFake: ["Date"] });
    await sharedCached("k", 1000, async () => ({ n: 1 }));
    await new Promise((r) => setTimeout(r, 0));
    __clearCache();
    vi.setSystemTime(Date.now() + 5000);
    expect(await sharedCached("k", 1000, async () => { throw new Error("rate limited"); })).toEqual({ n: 1 });
  });

  it("shared: without a platform cache it behaves like the local cache and still throws with nothing stale", async () => {
    await expect(sharedCached("x", 1000, async () => { throw new Error("down"); })).rejects.toThrow("down");
  });
});

/**
 * BUG-008 regression. On Workers, request B used to await request A's in-flight promise; when A was killed (1102) or
 * cancelled, B failed too. Each request now waits only on its own calls; finished values are still shared.
 */
describe("market cache: in-flight calls are per request on Workers", () => {
  const deferred = () => {
    let reject!: (e: Error) => void, resolve!: (v: number) => void;
    const promise = new Promise<number>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };

  it("a request does not fail because another request's call for the same key failed", async () => {
    const reqA = {}, reqB = {};
    let current: object = reqA;
    __setInflightScope(() => current);
    const a = deferred();
    const pa = cached("same", 1000, () => a.promise, { staleOnError: false });
    current = reqB;
    const fnB = vi.fn(async () => 7);
    const pb = cached("same", 1000, fnB, { staleOnError: false });
    a.reject(new Error("request A was killed"));
    await expect(pa).rejects.toThrow("request A was killed");
    await expect(pb).resolves.toBe(7);
    expect(fnB).toHaveBeenCalledTimes(1);
  });

  it("calls within one request are still de-duplicated, and a finished value is shared with other requests", async () => {
    const reqA = {}, reqB = {};
    let current: object = reqA;
    __setInflightScope(() => current);
    const fn = vi.fn(async () => { await new Promise((r) => setTimeout(r, 5)); return 1; });
    const [x, y] = await Promise.all([cached("k2", 1000, fn), cached("k2", 1000, fn)]);
    expect([x, y]).toEqual([1, 1]);
    expect(fn).toHaveBeenCalledTimes(1);
    current = reqB;
    expect(await cached("k2", 1000, fn)).toBe(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("on Workers outside any request (no scope) nothing is shared in flight", async () => {
    __setInflightScope(() => null);
    const a = deferred();
    const pa = cached("k3", 1000, () => a.promise, { staleOnError: false });
    const pb = cached("k3", 1000, async () => 2, { staleOnError: false });
    a.reject(new Error("gone"));
    await expect(pa).rejects.toThrow("gone");
    await expect(pb).resolves.toBe(2);
  });

  it("in Node (process-wide scope) concurrent calls still share one upstream call", async () => {
    const fn = vi.fn(async () => { await new Promise((r) => setTimeout(r, 5)); return 3; });
    expect(await Promise.all([cached("k4", 1000, fn), cached("k4", 1000, fn)])).toEqual([3, 3]);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("market cache: a request waits for another request's call instead of repeating it (BUG-019)", () => {
  const pending = <T,>() => {
    let resolve!: (v: T) => void, reject!: (e: Error) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };

  it("the second request gets the first request's value and does not call the provider", async () => {
    const reqA = {}, reqB = {};
    let current: object = reqA;
    __setInflightScope(() => current);
    const a = pending<number>();
    const pa = cached("w1", 1000, () => a.promise, { staleOnError: false });
    current = reqB;
    const fnB = vi.fn(async () => 9);
    const pb = cached("w1", 1000, fnB, { staleOnError: false });
    await new Promise((r) => setTimeout(r, 30));
    a.resolve(5);
    await expect(pa).resolves.toBe(5);
    await expect(pb).resolves.toBe(5);
    expect(fnB).not.toHaveBeenCalled();
  });

  it("a slow first request that is still running is waited for, however long it takes (one provider call)", async () => {
    vi.useFakeTimers();
    const reqA = {}, reqB = {};
    let current: object = reqA;
    __setInflightScope(() => current);
    const a = pending<number>();
    const pa = cached("w2", 1000, () => a.promise, { staleOnError: false });
    current = reqB;
    const fnB = vi.fn(async () => 7);
    const pb = cached("w2", 1000, fnB, { staleOnError: false });
    await vi.advanceTimersByTimeAsync(5000);
    expect(fnB).not.toHaveBeenCalled();
    a.resolve(3);
    await vi.advanceTimersByTimeAsync(50);
    await expect(pa).resolves.toBe(3);
    await expect(pb).resolves.toBe(3);
    expect(fnB).not.toHaveBeenCalled();
  });

  it("if the first request was cancelled (its timers stopped), the second loads the key itself within 0.5 s", async () => {
    vi.useFakeTimers();
    const reqA = {}, reqB = {};
    let current: object = reqA;
    __setInflightScope(() => current);
    __setHeartbeatTimer(() => undefined); // request A's own timers never fire again
    void cached("w3", 1000, () => new Promise<number>(() => {}), { staleOnError: false }); // never settles
    __setHeartbeatTimer(null);
    current = reqB;
    const fnB = vi.fn(async () => 7);
    const pb = cached("w3", 1000, fnB, { staleOnError: false });
    await vi.advanceTimersByTimeAsync(300);
    expect(fnB).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await expect(pb).resolves.toBe(7);
    expect(fnB).toHaveBeenCalledTimes(1);
  });

  it("a request does not wait at all for a call whose request is already gone", async () => {
    vi.useFakeTimers();
    const reqA = {}, reqB = {};
    let current: object = reqA;
    __setInflightScope(() => current);
    __setHeartbeatTimer(() => undefined);
    void cached("w6", 1000, () => new Promise<number>(() => {}), { staleOnError: false });
    __setHeartbeatTimer(null);
    await vi.advanceTimersByTimeAsync(1000);
    current = reqB;
    const fnB = vi.fn(async () => 4);
    const pb = cached("w6", 1000, fnB, { staleOnError: false });
    expect(fnB).toHaveBeenCalledTimes(1); // no wait: called at once
    await expect(pb).resolves.toBe(4);
  });

  it("a request stops waiting after 12 s even if the first request is still running", async () => {
    vi.useFakeTimers();
    const reqA = {}, reqB = {};
    let current: object = reqA;
    __setInflightScope(() => current);
    void cached("w7", 1000, () => new Promise<number>(() => {}), { staleOnError: false });
    current = reqB;
    const fnB = vi.fn(async () => 5);
    const pb = cached("w7", 1000, fnB, { staleOnError: false });
    await vi.advanceTimersByTimeAsync(11_900);
    expect(fnB).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await expect(pb).resolves.toBe(5);
  });

  it("if the first request's call fails, the second request calls the provider itself", async () => {
    const reqA = {}, reqB = {};
    let current: object = reqA;
    __setInflightScope(() => current);
    const a = pending<number>();
    const pa = cached("w4", 1000, () => a.promise, { staleOnError: false });
    current = reqB;
    const fnB = vi.fn(async () => 8);
    const pb = cached("w4", 1000, fnB, { staleOnError: false });
    a.reject(new Error("rate limited"));
    await expect(pa).rejects.toThrow("rate limited");
    await expect(pb).resolves.toBe(8);
    expect(fnB).toHaveBeenCalledTimes(1);
  });

  it("in Node (process-wide scope) nothing waits: concurrent calls share one promise as before", async () => {
    const fn = vi.fn(async () => { await new Promise((r) => setTimeout(r, 5)); return 6; });
    expect(await Promise.all([cached("w5", 1000, fn), cached("w5", 1000, fn)])).toEqual([6, 6]);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
