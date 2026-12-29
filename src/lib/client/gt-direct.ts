"use client";
import { GT_ACCEPT, gtPoolsUrl, parseLargestPool } from "@/lib/market/gt-ohlcv";
import { upstreamError } from "./api";

/** Pauses before the second and third try: GeckoTerminal counts requests per minute and address. */
const PAUSES_MS = [3_000, 9_000];
let pause = (ms: number, signal?: AbortSignal) => new Promise<void>((r) => {
  const id = setTimeout(r, ms);
  signal?.addEventListener("abort", () => { clearTimeout(id); r(); }, { once: true });
});
/** Tests: replace the pause. */
export function __setDirectPause(fn: typeof pause) { pause = fn; }

/**
 * The public GeckoTerminal API from the visitor's own connection, for what the server could not read just now. A
 * refusal is tried again twice. It carries no CORS header, so the browser reports it as a network error ("Failed to
 * fetch"), not as 429: both count as a refusal, and what is shown in the end is the site's own translated message.
 */
export async function gtDirect<T>(url: string, parse: (body: unknown) => T, signal?: AbortSignal): Promise<T> {
  for (let i = 0; ; i++) {
    let why = "rate limited";
    try {
      const r = await fetch(url, { headers: { Accept: GT_ACCEPT }, signal });
      if (r.ok) return parse(await r.json());
      if (r.status !== 429) why = `HTTP ${r.status}`;
      if (r.status !== 429 && r.status < 500) throw upstreamError("geckoterminal", why);
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
    }
    if (i >= PAUSES_MS.length) throw upstreamError("geckoterminal", why);
    await pause(PAUSES_MS[i], signal);
    signal?.throwIfAborted();
  }
}

/** `pool` as the server knows it; without one, the browser finds the largest pool itself. */
export const gtDirectPool = async (mint: string, pool: string | null | undefined, signal?: AbortSignal) => pool ?? (await gtDirect(gtPoolsUrl(mint), parseLargestPool, signal));
