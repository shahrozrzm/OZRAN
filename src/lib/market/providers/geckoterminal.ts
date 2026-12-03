import { fetchJson } from "../http";
import type { Candle, Timeframe } from "../types";

/** Keyless OHLCV for Solana pools. ~30 calls/min on the free tier. */
export const GT_TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];
const MAP: Record<string, { tf: "minute" | "hour" | "day"; agg: number }> = {
  "1m": { tf: "minute", agg: 1 },
  "5m": { tf: "minute", agg: 5 },
  "15m": { tf: "minute", agg: 15 },
  "1h": { tf: "hour", agg: 1 },
  "4h": { tf: "hour", agg: 4 },
  "1d": { tf: "day", agg: 1 },
};

export async function gtOhlcv(pool: string, timeframe: Timeframe, mint?: string): Promise<Candle[]> {
  const m = MAP[timeframe];
  if (!m) throw new Error(`Unsupported timeframe ${timeframe}`);
  const token = mint ? `&token=${mint}` : "";
  const data = await fetchJson<{ data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } } }>(
    "geckoterminal",
    `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/${m.tf}?aggregate=${m.agg}&limit=300&currency=usd${token}`,
    { headers: { Accept: "application/json;version=20230302" } },
  );
  return data.data.attributes.ohlcv_list
    .map(([t, o, h, l, c, v]) => ({ time: t, open: o, high: h, low: l, close: c, volume: v }))
    .sort((a, b) => a.time - b.time);
}
