/**
 * GeckoTerminal URLs and parsers (candles, trades, pools), shared by the server provider and the browser fallback.
 * Plain functions only (no server imports), so the price chart and the trade list can call the same public API from
 * the user's browser when the server's shared egress is rate-limited.
 */
import type { Candle, Timeframe, TokenTrade } from "./types";

export const GT_TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d", "1w"];
const MAP: Partial<Record<Timeframe, { tf: "minute" | "hour" | "day"; agg: number }>> = {
  "1m": { tf: "minute", agg: 1 },
  "5m": { tf: "minute", agg: 5 },
  "15m": { tf: "minute", agg: 15 },
  "1h": { tf: "hour", agg: 1 },
  "4h": { tf: "hour", agg: 4 },
  "1d": { tf: "day", agg: 1 },
  // The provider has no weekly candles: parseGtOhlcv builds them from its daily ones.
  "1w": { tf: "day", agg: 1 },
};
const WEEK = 7 * 86_400;
/** 1970-01-05, a Monday: weeks start on Monday 00:00 UTC. */
const FIRST_MONDAY = 4 * 86_400;
export const GT_ACCEPT = "application/json;version=20230302";
const POOL_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function gtOhlcvUrl(pool: string, timeframe: Timeframe, mint?: string): string {
  const m = MAP[timeframe];
  if (!m) throw new Error(`Unsupported timeframe ${timeframe}`);
  // Only base58 addresses ever reach the URL.
  if (!POOL_RE.test(pool) || (mint && !POOL_RE.test(mint))) throw new Error("Invalid address");
  const token = mint ? `&token=${mint}` : "";
  return `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/${m.tf}?aggregate=${m.agg}&limit=${timeframe === "1w" ? 1000 : 300}&currency=usd${token}`;
}

type GtOhlcvBody = { data?: { attributes?: { ohlcv_list?: unknown } } };

/** Weekly candles from daily ones (oldest first): first open, last close, highest high, lowest low, summed volume. */
export function toWeekly(days: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const d of days) {
    const time = Math.floor((d.time - FIRST_MONDAY) / WEEK) * WEEK + FIRST_MONDAY;
    const w = out.at(-1);
    if (w?.time === time) {
      w.high = Math.max(w.high, d.high);
      w.low = Math.min(w.low, d.low);
      w.close = d.close;
      w.volume = (w.volume ?? 0) + (d.volume ?? 0);
    } else out.push({ ...d, time });
  }
  return out;
}

export function parseGtOhlcv(body: unknown, timeframe?: Timeframe): Candle[] {
  const list = (body as GtOhlcvBody)?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) throw new Error("Unexpected chart response");
  const candles = list
    .filter((r): r is number[] => Array.isArray(r) && r.length >= 6 && r.every((x) => typeof x === "number" && Number.isFinite(x)))
    .map(([t, o, h, l, c, v]) => ({ time: t, open: o, high: h, low: l, close: c, volume: v }))
    .sort((a, b) => a.time - b.time);
  return timeframe === "1w" ? toWeekly(candles) : candles;
}

export type GtTrades = { data?: { attributes?: { tx_hash?: string; tx_from_address?: string; kind?: string; from_token_amount?: string; to_token_amount?: string; volume_in_usd?: string; block_timestamp?: string } }[] };

/** Rows with a missing or odd field are dropped, never filled in. Exported for tests. */
export function parseTrades(body: GtTrades): TokenTrade[] {
  return (body.data ?? []).flatMap(({ attributes: a }) => {
    if (!a?.tx_hash || !a.tx_from_address || !a.block_timestamp || (a.kind !== "buy" && a.kind !== "sell")) return [];
    const amount = Number(a.kind === "buy" ? a.to_token_amount : a.from_token_amount);
    const usd = Number(a.volume_in_usd ?? NaN);
    if (!Number.isFinite(amount) || Number.isNaN(Date.parse(a.block_timestamp))) return [];
    return [{ signature: a.tx_hash, kind: a.kind, amount, usd: Number.isFinite(usd) ? usd : null, wallet: a.tx_from_address, time: a.block_timestamp }];
  });
}

export function gtTradesUrl(pool: string, mint: string): string {
  if (!POOL_RE.test(pool) || !POOL_RE.test(mint)) throw new Error("Invalid address");
  return `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/trades?token=${mint}`;
}

export function gtPoolsUrl(mint: string): string {
  if (!POOL_RE.test(mint)) throw new Error("Invalid address");
  return `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/pools?page=1`;
}

type GtPools = { data?: { attributes?: { address?: string; reserve_in_usd?: string } }[] };
/** The pool with the most liquidity, or null when the token has none. */
export function parseLargestPool(body: unknown): string | null {
  const list = (body as GtPools)?.data;
  if (!Array.isArray(list)) throw new Error("Unexpected pools response");
  const pools = list.flatMap(({ attributes: a }) => (a?.address && POOL_RE.test(a.address) ? [{ address: a.address, usd: Number(a.reserve_in_usd) || 0 }] : []));
  return pools.sort((a, b) => b.usd - a.usd)[0]?.address ?? null;
}
