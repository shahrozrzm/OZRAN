import { fetchJson } from "../http";
import type { Candle, Timeframe } from "../types";
import { GT_ACCEPT, gtOhlcvUrl, gtPoolsUrl, parseGtOhlcv, parseLargestPool } from "../gt-ohlcv";

/** Keyless OHLCV for Solana pools. ~30 calls/min on the free tier. */
export { GT_TIMEFRAMES } from "../gt-ohlcv";

export async function gtOhlcv(pool: string, timeframe: Timeframe, mint?: string): Promise<Candle[]> {
  const data = await fetchJson<unknown>("geckoterminal", gtOhlcvUrl(pool, timeframe, mint), { headers: { Accept: GT_ACCEPT } });
  return parseGtOhlcv(data, timeframe);
}

export async function gtLargestPool(mint: string): Promise<string | null> {
  return parseLargestPool(await fetchJson<unknown>("geckoterminal", gtPoolsUrl(mint), { headers: { Accept: GT_ACCEPT } }));
}
