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
/*
 * Waiting for another request's call (BUG-019). Without any sharing, two requests for the same uncached key a few
 * milliseconds apart each call the provider, and the second is often rate-limited (Jupiter 429, shown as a 502). So on
 * Workers a request that finds another request already loading the key waits for that value to arrive in `store`,
 * checking with its own timers: it never awaits the other request's promise (BUG-008).
 * While it loads, the loading request marks itself alive every ALIVE_MS with its own timer. A cancelled or killed
 * request's timers stop, so a waiting request gives up after DEAD_AFTER_MS without a sign of life and loads the key
 * itself; it also does so when the other call fails, or after MAX_WAIT_MS (above the providers' 10 s fetch timeout).
 */
type Loading = { scope: object; since: number; alive: number };
const loading = new Map<string, Loading>();
const POLL_MS = 25, ALIVE_MS = 100, DEAD_AFTER_MS = 400, MAX_WAIT_MS = 12_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const live = (l: Loading, now = Date.now()) => now - l.alive <= DEAD_AFTER_MS && now - l.since < MAX_WAIT_MS;
let heartbeatTimer: (fn: () => void, ms: number) => unknown = (fn, ms) => setTimeout(fn, ms);
/** Tests: stand in for the loading request's own timer (a no-op timer = a request that was cancelled). */
export function __setHeartbeatTimer(fn: ((fn: () => void, ms: number) => unknown) | null) {
  heartbeatTimer = fn ?? ((f, ms) => setTimeout(f, ms));
}
async function waitForOther(key: string, other: Loading): Promise<Entry | null> {
  for (;;) {
    await sleep(POLL_MS);
    const e = store.get(key);
    if (e && e.expires > Date.now()) return e;
    if (loading.get(key) !== other || !live(other)) return null;
  }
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
  const scope = scopeOf();
  const inflight = inflightMap();
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = (async () => {
    let mine: Loading | null = null;
    try {
      if (scope) {
        const other = loading.get(key);
        if (other && other.scope !== scope && live(other)) {
          const e = await waitForOther(key, other);
          if (e) return e.value as T;
          hit = store.get(key) ?? hit;
        }
        const now = Date.now();
        loading.set(key, (mine = { scope, since: now, alive: now }));
        const me = mine;
        const beat = () => { if (loading.get(key) === me) { me.alive = Date.now(); heartbeatTimer(beat, ALIVE_MS); } };
        heartbeatTimer(beat, ALIVE_MS);
        if (loading.size > 500) for (const [k, l] of loading) if (!live(l, now)) loading.delete(k);
      }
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
      }
    } finally {
      inflight.delete(key);
      if (mine && loading.get(key) === mine) loading.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

export function __clearCache() {
  store.clear();
  processInflight.clear();
  loading.clear();
}

/** `cached` with the shared layer on: for public, plain-JSON upstream data only (market lists, search, token info). */
export const sharedCached = <T>(key: string, ttlMs: number, fn: () => Promise<T>) => cached(key, ttlMs, fn, { shared: true });
