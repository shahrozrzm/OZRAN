/**
 * BUG-021: a wallet balance read that failed once stayed empty until the page was reloaded, so the sell and
 * amount presets stayed off. A failed read is now tried again a bounded number of times, with a growing pause.
 *
 * At most `delays.length` extra reads per failure (3 by default). The Solana RPC client already retries a
 * 429 answer on its own before it throws, so a rate-limited read is not retried again here (`retryable`).
 */
export const READ_RETRY_DELAYS_MS: readonly number[] = [1_000, 2_000, 4_000];

export type ReadResult<T> = { ok: true; value: T } | { ok: false };

export async function readWithRetry<T>(
  read: () => Promise<T>,
  opts: {
    delays?: readonly number[];
    /** True once the result is no longer wanted (newer read, unmount): no further attempts are made. */
    stopped?: () => boolean;
    retryable?: (e: unknown) => boolean;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<ReadResult<T>> {
  const delays = opts.delays ?? READ_RETRY_DELAYS_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 0; ; attempt++) {
    if (opts.stopped?.()) return { ok: false };
    try {
      return { ok: true, value: await read() };
    } catch (e) {
      if (attempt >= delays.length || (opts.retryable && !opts.retryable(e))) return { ok: false };
      await sleep(delays[attempt]);
    }
  }
}

/** The RPC client throws "429 Too Many Requests: …" after its own retries; do not add more on top. */
export function notRateLimited(e: unknown): boolean {
  return !/\b429\b/.test(e instanceof Error ? e.message : String(e));
}
