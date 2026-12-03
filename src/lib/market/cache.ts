/** Tiny TTL cache with in-flight de-duplication, shared across requests in one server instance. */
type Entry = { value: unknown; expires: number };
const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>, opts: { staleOnError?: boolean } = { staleOnError: true }): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = (async () => {
    try {
      const value = await fn();
      store.set(key, { value, expires: Date.now() + ttlMs });
      if (store.size > 2000) {
        const now = Date.now();
        for (const [k, e] of store) if (e.expires < now) store.delete(k);
      }
      return value;
    } catch (e) {
      // Serve the last good value (clearly older) rather than nothing, if we have one.
      if (opts.staleOnError && hit) return hit.value as T;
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
  inflight.clear();
}
