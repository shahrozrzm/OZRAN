/**
 * One value for a whole Worker instance whose start runs inside the first request that needs it (BUG-061).
 *
 * Cloudflare can stop that request in the middle (error 1102). Its half-started value would then stay for good, and every
 * later request would wait for a start nobody continues. Starting never waits for the network, so it ends within its own
 * request: when another request finds it unfinished, the first one is gone and the value is made again.
 */
export function sharedStart<T extends object>(make: (ready: () => void) => T, scope: () => object): () => T {
  let value: T | undefined;
  let owner: object | undefined; // the request that is starting `value`; undefined once it is ready
  return () => {
    if (value && !owner) return value;
    const me = scope();
    if (!value || owner !== me) {
      owner = me;
      value = make(() => { if (owner === me) owner = undefined; });
    }
    return value;
  };
}
