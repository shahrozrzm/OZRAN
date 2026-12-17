import { afterEach, describe, expect, it, vi } from "vitest";
import { __clearCache, __setInflightScope, cached, sharedCached } from "@/lib/market/cache";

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

afterEach(() => { __clearCache(); __setInflightScope(null); delete (globalThis as { caches?: unknown }).caches; vi.useRealTimers(); });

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
