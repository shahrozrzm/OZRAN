import { afterEach, describe, expect, it, vi } from "vitest";
import { __clearCache, cached, sharedCached } from "@/lib/market/cache";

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

afterEach(() => { __clearCache(); delete (globalThis as { caches?: unknown }).caches; vi.useRealTimers(); });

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
