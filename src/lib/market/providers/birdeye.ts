import { fetchJson } from "../http";
import type { Candle, Timeframe } from "../types";
import { serverEnv } from "@/lib/env";

export const BE_TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d", "1w", "1M"];
const TYPE: Record<Timeframe, string> = { "1m": "1m", "5m": "5m", "15m": "15m", "1h": "1H", "4h": "4H", "1d": "1D", "1w": "1W", "1M": "1M" };
const SPAN: Record<Timeframe, number> = { "1m": 300 * 60, "5m": 300 * 300, "15m": 300 * 900, "1h": 300 * 3600, "4h": 300 * 14400, "1d": 300 * 86400, "1w": 200 * 604800, "1M": 60 * 2592000 };

export function birdeyeConfigured() {
  return !!serverEnv().birdeyeApiKey;
}

export async function beOhlcv(mint: string, tf: Timeframe): Promise<Candle[]> {
  const now = Math.floor(Date.now() / 1000);
  const data = await fetchJson<{ data: { items: { unixTime: number; o: number; h: number; l: number; c: number; v: number }[] } }>(
    "birdeye",
    `https://public-api.birdeye.so/defi/ohlcv?address=${mint}&type=${TYPE[tf]}&time_from=${now - SPAN[tf]}&time_to=${now}`,
    { headers: { "X-API-KEY": serverEnv().birdeyeApiKey, "x-chain": "solana" } },
  );
  return data.data.items.map((i) => ({ time: i.unixTime, open: i.o, high: i.h, low: i.l, close: i.c, volume: i.v }));
}
