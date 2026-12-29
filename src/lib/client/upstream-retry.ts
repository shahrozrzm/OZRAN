import { ClientApiError } from "./api";

/** Pauses before the second and third try. Jupiter's keyless service opens its short window again after a few seconds. */
/** Not the chart and the trades: there the browser asks the public source itself at once (gt-direct.ts). */
const ASKED_AGAIN = /^\/api\/market\/(?!chart|trades)/;
const PAUSES_MS = [2_500, 6_000];
let pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Tests: replace the pause. */
export function __setUpstreamPause(fn: typeof pause) { pause = fn; }

/**
 * Market lists and prices whose provider refused a short burst (BUG-019): asked again twice while the page still shows
 * its placeholder, instead of an error the person has to click away. Any other failure is shown at once. The pauses
 * vary, so the lists of one page do not all come back in the same instant.
 */
export async function withUpstreamRetry<T>(path: string, read: () => Promise<T>, stopped: () => boolean): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await read();
    } catch (e) {
      const refused = e instanceof ClientApiError && e.status === 502 && e.code === "UPSTREAM_ERROR" && ASKED_AGAIN.test(path);
      if (!refused || i >= PAUSES_MS.length || stopped()) throw e;
      await pause(PAUSES_MS[i] * (0.8 + Math.random() * 0.6));
      if (stopped()) throw e;
    }
  }
}
