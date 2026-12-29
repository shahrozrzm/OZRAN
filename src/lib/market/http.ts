import type { ProviderId } from "./types";
import { markHealth } from "./health";

export class ProviderError extends Error {
  constructor(public provider: ProviderId, public status: number, message: string) {
    super(message);
  }
}

/*
 * One retry on a rate limit (BUG-019). Providers' free tiers (Jupiter's lite API above all) answer 429 to short bursts,
 * for example two people searching the same new term at once from different Worker isolates, which no in-memory sharing
 * can merge. A rate-limited GET is tried once more after a short pause (Retry-After when it is 2 s or less, otherwise
 * 500–900 ms). Only GET: a POST may send a transaction or create an order, and is never repeated here.
 */
const RETRY_AFTER_MAX_MS = 2_000;
let pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Tests: replace the pause before the retry. */
export function __setRetryPause(fn: ((ms: number) => Promise<void>) | null) {
  pause = fn ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
}
function retryDelayMs(res: Response): number {
  const after = Number(res.headers.get("retry-after"));
  if (Number.isFinite(after) && after > 0 && after * 1000 <= RETRY_AFTER_MAX_MS) return after * 1000;
  return 500 + Math.floor(Math.random() * 400);
}

/*
 * Jupiter with an API key, and without one when the key does not help. A key that is refused (401, 403: mistyped, expired,
 * without access to one API) must not close every swap, so the same request goes to the keyless address, as before the key.
 * A key whose allowance is used up (429) does the same for reads and for building an unsigned swap. Creating, cancelling and
 * sending an order are not moved on a 429: their steps belong together, and the visitor is told that Jupiter is busy.
 */
const JUP_KEYED = "https://api.jup.ag/";
const JUP_KEYLESS = "https://lite-api.jup.ag/";
function withoutKey(url: string, init: RequestInit, status: number): { url: string; init: RequestInit } | null {
  if (!url.startsWith(JUP_KEYED)) return null;
  const path = url.slice(JUP_KEYED.length).split("?")[0];
  const read = (init.method ?? "GET").toUpperCase() === "GET" || path === "swap/v1/swap";
  if (status !== 401 && status !== 403 && !(status === 429 && read)) return null;
  // The status and the path only: never the key.
  console.warn(`[jupiter] ${status} with the API key on /${path}, asked again without it`);
  const headers = new Headers(init.headers);
  headers.delete("x-api-key");
  return { url: JUP_KEYLESS + url.slice(JUP_KEYED.length), init: { ...init, headers } };
}

export async function fetchJson<T>(provider: ProviderId, url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const { timeoutMs = 10_000, ...given } = init;
  let rest: RequestInit = { ...given, headers: new Headers(given.headers) };
  if (!(rest.headers as Headers).has("accept")) (rest.headers as Headers).set("accept", "application/json");
  const retryable = (rest.method ?? "GET").toUpperCase() === "GET";
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      const msg = (e as Error).name === "TimeoutError" ? "timeout" : (e as Error).message;
      markHealth(provider, false, msg);
      throw new ProviderError(provider, 0, msg);
    }
    const keyless = withoutKey(url, rest, res.status);
    if (keyless) {
      await res.body?.cancel().catch(() => {});
      ({ url, init: rest } = keyless);
      attempt--; // the keyless address keeps its own one retry
      continue;
    }
    if (res.status !== 429 || !retryable || attempt > 0) break;
    await res.body?.cancel().catch(() => {});
    await pause(retryDelayMs(res));
  }
  if (!res.ok) {
    // 4xx (other than 429) means the request was rejected (e.g. no route), not that the provider is down.
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      const body = (await res.json().catch(() => null)) as { error?: string; message?: string; errorCode?: string } | null;
      markHealth(provider, true, null);
      throw new ProviderError(provider, res.status, body?.error ?? body?.message ?? body?.errorCode ?? `HTTP ${res.status}`);
    }
    const msg = res.status === 429 ? "rate limited" : `HTTP ${res.status}`;
    markHealth(provider, false, msg);
    throw new ProviderError(provider, res.status, msg);
  }
  markHealth(provider, true, null);
  return (await res.json()) as T;
}
