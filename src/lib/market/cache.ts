import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Tiny TTL cache with in-flight de-duplication. Finished values are shared across requests in one server instance.
 * With `shared: true` (plain-JSON values only, e.g. public market data) a second layer uses the platform's Cache
 * API when there is one (Cloudflare: shared by every Worker instance in a data centre), so a busy site does not call
 * the upstream once per instance and hit its rate limit. That layer also keeps the last good value for a day, which is
 * served (clearly older, with its own fetchedAt) only when the upstream fails.
 */
type Entry = { value: unknown; expires: number };
const store = new Map<string, Entry>();

/*
 * In-flight calls (BUG-008). On Cloudflare Workers a promise started by one request must not be awaited by another: when
 * the first request is cancelled (client gone) or killed (error 1102), every request waiting on its promise fails with
 * it (HTTP 500). There each request de-duplicates only its own concurrent calls; values are still shared through
 * `store` once they arrive. In Node one process-wide map is safe and is kept.
 */
const onWorkers = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
const processInflight = new Map<string, Promise<unknown>>();
const requestInflight = new WeakMap<object, Map<string, Promise<unknown>>>();
const workerScope = (): object | null => {
  try { return getCloudflareContext().ctx; } catch { return null; }
};
let scopeOf: () => object | null | undefined = () => (onWorkers ? workerScope() : undefined);
/** The in-flight map for the current request (Workers), or the process-wide one (undefined scope). */
function inflightMap(): Map<string, Promise<unknown>> {
  const scope = scopeOf();
  if (scope === undefined) return processInflight;
  if (scope === null) return new Map(); // on Workers outside a request: share nothing
  let m = requestInflight.get(scope);
  if (!m) requestInflight.set(scope, (m = new Map()));
  return m;
}
/** Tests: stand in for "which request is this" (undefined = process-wide sharing, as in Node). */
export function __setInflightScope(fn: (() => object | null | undefined) | null) {
  scopeOf = fn ?? (() => (onWorkers ? workerScope() : undefined));
}
const STALE_KEEP_SEC = 24 * 3600;

type EdgeCache = { match(req: string): Promise<Response | undefined>; put(req: string, res: Response): Promise<void> };
const edge = (): EdgeCache | null => (globalThis as { caches?: { default?: EdgeCache } }).caches?.default ?? null;
const edgeUrl = (key: string) => `https://cache.ozran.internal/v1/${encodeURIComponent(key)}`;
async function edgeGet(key: string): Promise<Entry | null> {
  try {
    const r = await edge()?.match(edgeUrl(key));
    return r ? ((await r.json()) as Entry) : null;
  } catch { return null; }
}
function edgePut(key: string, e: Entry) {
  const c = edge();
  if (!c) return;
  try {
    const body = JSON.stringify(e);
    void c.put(edgeUrl(key), new Response(body, { headers: { "content-type": "application/json", "cache-control": `max-age=${STALE_KEEP_SEC}` } })).catch(() => {});
  } catch { /* not JSON-safe: local cache only */ }
}

export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>, opts: { staleOnError?: boolean; shared?: boolean } = { staleOnError: true }): Promise<T> {
  const staleOnError = opts.staleOnError ?? true;
  let hit = store.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const inflight = inflightMap();
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = (async () => {
    if (opts.shared) {
      const e = await edgeGet(key);
      if (e && e.expires > Date.now()) { store.set(key, e); return e.value as T; }
      if (e && (!hit || e.expires > hit.expires)) hit = e;
    }
    try {
      const value = await fn();
      const entry = { value, expires: Date.now() + ttlMs };
      store.set(key, entry);
      if (opts.shared) edgePut(key, entry);
      if (store.size > 2000) {
        const now = Date.now();
        for (const [k, e] of store) if (e.expires < now) store.delete(k);
      }
      return value;
    } catch (e) {
      // Serve the last good value (clearly older) rather than nothing, if we have one.
      if (staleOnError && hit) return hit.value as T;
      throw e;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

export function __clearCache() {
  store.clear();
  processInflight.clear();
}

/** `cached` with the shared layer on: for public, plain-JSON upstream data only (market lists, search, token info). */
export const sharedCached = <T>(key: string, ttlMs: number, fn: () => Promise<T>) => cached(key, ttlMs, fn, { shared: true });
