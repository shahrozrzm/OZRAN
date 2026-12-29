import "server-only";
import { featureable } from "./moderation";
import { sharedCached } from "./cache";
import { getHealth } from "./health";
import { jupCategory, jupPrices, jupRecent, jupSearch, jupTokensByMints, jupVerified, type JupCategory, type JupInterval } from "./providers/jupiter";
import { cgMarkets, cgOhlc, coingeckoConfigured, MAJORS } from "./providers/coingecko";
import { dsPairsForToken, dsTopBoostedSolana } from "./providers/dexscreener";
import { gtLargestPool, gtOhlcv, GT_TIMEFRAMES } from "./providers/geckoterminal";
import { ProviderError } from "./http";
import { beOhlcv, birdeyeConfigured, BE_TIMEFRAMES } from "./providers/birdeye";
import type { ChartSeries, MarketToken, ProviderHealth, Timeframe } from "./types";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { serverEnv } from "@/lib/env";

export type MarketCategory = "majors" | "trending" | "top" | "organic" | "new" | "verified" | "boosted";
export const SORT_KEYS = ["marketCap", "volume24h", "change24h", "change1h", "priceUsd", "liquidity", "holders", "fdv", "traders24h", "organicScore", "createdAt"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export async function getMajors(): Promise<{ items: MarketToken[]; degraded: boolean }> {
  try {
    const items = await sharedCached("cg:majors", 60_000, () => cgMarkets(MAJORS.map((m) => m.cgId)));
    return { items, degraded: false };
  } catch {
    // CoinGecko unavailable: fall back to Jupiter for the Solana-native assets only.
    // BTC/ETH/BNB are omitted rather than shown with invented values.
    const mints = MAJORS.flatMap((m) => (m.solanaMint ? [m.solanaMint] : []));
    const items = await sharedCached("jup:majors-fallback", 60_000, () => jupTokensByMints(mints)).catch(() => []);
    return { items, degraded: true };
  }
}

export async function getCategory(category: MarketCategory, interval: JupInterval = "24h"): Promise<MarketToken[]> {
  return featureable(await rawCategory(category, interval));
}

async function rawCategory(category: MarketCategory, interval: JupInterval): Promise<MarketToken[]> {
  switch (category) {
    case "majors":
      return (await getMajors()).items;
    case "trending":
      return sharedCached(`jup:trending:${interval}`, 60_000, () => jupCategory("toptrending", interval, 100));
    case "top":
      return sharedCached(`jup:traded:${interval}`, 60_000, () => jupCategory("toptraded", interval, 100));
    case "organic":
      return sharedCached(`jup:organic:${interval}`, 60_000, () => jupCategory("toporganicscore" as JupCategory, interval, 100));
    case "new":
      return sharedCached("jup:recent", 30_000, () => jupRecent(100));
    case "verified":
      return sharedCached("jup:verified", 10 * 60_000, async () => (await jupVerified()).sort((a, b) => (b.marketCap ?? 0) - (a.marketCap ?? 0)).slice(0, 500));
    case "boosted":
      return sharedCached("ds:boosted", 120_000, async () => {
        const mints = await dsTopBoostedSolana(30);
        const tokens = await jupTokensByMints(mints);
        const order = new Map(mints.map((m, i) => [m, i]));
        return tokens.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      });
  }
}

export function sortTokens(items: MarketToken[], sort: SortKey | undefined, dir: "asc" | "desc" = "desc") {
  if (!sort) return items;
  const val = (t: MarketToken) => (sort === "createdAt" ? (t.createdAt ? Date.parse(t.createdAt) : null) : (t[sort] as number | null));
  return [...items].sort((a, b) => {
    const va = val(a);
    const vb = val(b);
    if (va == null && vb == null) return 0;
    if (va == null) return 1; // unknown values always last
    if (vb == null) return -1;
    return dir === "desc" ? vb - va : va - vb;
  });
}

export type TokenFilter = { q?: string; verifiedOnly?: boolean; minLiquidity?: number; minMarketCap?: number; minVolume?: number; change?: "gainers" | "losers" };

export function filterTokens(items: MarketToken[], f: TokenFilter) {
  const q = f.q?.trim().toLowerCase();
  return items.filter(
    (t) =>
      (!q || t.symbol.toLowerCase().includes(q) || t.name.toLowerCase().includes(q) || t.id.toLowerCase() === q) &&
      (!f.verifiedOnly || t.verified) &&
      (!f.minLiquidity || (t.liquidity ?? 0) >= f.minLiquidity) &&
      (!f.minMarketCap || (t.marketCap ?? 0) >= f.minMarketCap) &&
      (!f.minVolume || (t.volume24h ?? 0) >= f.minVolume) &&
      (!f.change || (t.change24h != null && (f.change === "gainers" ? t.change24h > 0 : t.change24h < 0))),
  );
}

/** Facts about a token list, computed only from provider values that are present (unknowns are counted, not guessed). */
export function summarizeTokens(items: MarketToken[]) {
  const withChange = items.filter((t) => t.change24h != null && Number.isFinite(t.change24h));
  const sorted = [...withChange].sort((a, b) => b.change24h! - a.change24h!);
  const changes = sorted.map((t) => t.change24h!).sort((a, b) => a - b);
  const mid = changes.length ? (changes.length % 2 ? changes[(changes.length - 1) / 2] : (changes[changes.length / 2 - 1] + changes[changes.length / 2]) / 2) : null;
  const pick = (t: MarketToken | undefined) => (t ? { id: t.id, symbol: t.symbol, icon: t.icon, change24h: t.change24h } : null);
  const vols = items.filter((t) => t.volume24h != null);
  return {
    count: items.length,
    gainers: withChange.filter((t) => t.change24h! > 0).length,
    losers: withChange.filter((t) => t.change24h! < 0).length,
    unknownChange: items.length - withChange.length,
    medianChange24h: mid,
    totalVolume24h: vols.length ? vols.reduce((a, t) => a + t.volume24h!, 0) : null,
    volumeReported: vols.length,
    topGainer: pick((sorted[0]?.change24h ?? 0) > 0 ? sorted[0] : undefined),
    topLoser: pick((sorted.at(-1)?.change24h ?? 0) < 0 ? sorted.at(-1) : undefined),
  };
}

export async function searchTokens(q: string) {
  const query = q.trim();
  if (!query) return [];
  return sharedCached(`jup:search:${query.toLowerCase()}`, 30_000, () => jupSearch(query));
}

export async function getToken(id: string): Promise<MarketToken | null> {
  if (id.startsWith("cg:")) {
    const cgId = id.slice(3);
    if (!/^[a-z0-9-]{1,64}$/.test(cgId)) return null;
    const list = await sharedCached(`cg:token:${cgId}`, 60_000, () => cgMarkets([cgId]));
    return list[0] ?? null;
  }
  if (!isValidSolanaAddress(id)) return null;
  const list = await sharedCached(`jup:token:${id}`, 30_000, () => jupSearch(id));
  return list.find((t) => t.id === id) ?? null;
}

/** Market data for a set of asset ids (mints or cg:<id>), in input order; unknown ids are omitted. */
export async function getTokensByIds(ids: string[]): Promise<MarketToken[]> {
  const mints = [...new Set(ids.filter(isValidSolanaAddress))].sort();
  const cgIds = [...new Set(ids.filter((i) => i.startsWith("cg:")).map((i) => i.slice(3)).filter((i) => /^[a-z0-9-]{1,64}$/.test(i)))].sort();
  const [a, b] = await Promise.all([
    mints.length ? sharedCached(`jup:mints:${mints.join(",")}`, 60_000, () => jupTokensByMints(mints)) : Promise.resolve([] as MarketToken[]),
    cgIds.length ? sharedCached(`cg:ids:${cgIds.join(",")}`, 60_000, () => cgMarkets(cgIds)).catch(() => [] as MarketToken[]) : Promise.resolve([] as MarketToken[]),
  ]);
  const byId = new Map([...a, ...b].map((t) => [t.id, t]));
  return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
}

export async function getPairs(mint: string) {
  return sharedCached(`ds:pairs:${mint}`, 60_000, () => dsPairsForToken(mint));
}

export async function getPrices(mints: string[]) {
  const uniq = [...new Set(mints)].filter(isValidSolanaAddress).sort();
  if (!uniq.length) return {};
  return sharedCached(`jup:prices:${uniq.join(",")}`, 20_000, () => jupPrices(uniq));
}

/** The provider refused or did not answer, as opposed to "this request is wrong". */
export const unreachable = (e: unknown) => e instanceof ProviderError && (e.status === 429 || e.status === 0 || e.status >= 500);

/**
 * The largest pool of a token, for its chart and trades. It hardly ever changes, so it is kept for half an hour. Two
 * sources: DexScreener, and GeckoTerminal when that one refuses (BUG-092: one refusal took the chart and the trades away).
 */
export async function poolOf(mint: string): Promise<string | null> {
  return sharedCached(`pool:${mint}`, 30 * 60_000, async () => {
    try {
      return (await getPairs(mint)).pairs[0]?.pairAddress ?? null;
    } catch (e) {
      if (!unreachable(e)) throw e;
      return gtLargestPool(mint);
    }
  });
}

/** Which candle intervals are actually available for an asset, given configured providers. */
export function supportedTimeframes(id: string): Timeframe[] {
  if (id.startsWith("cg:")) return ["4h", "1d"];
  if (birdeyeConfigured()) return BE_TIMEFRAMES;
  return GT_TIMEFRAMES;
}

const GT_TTL: Partial<Record<Timeframe, number>> = { "1m": 30_000, "5m": 60_000, "15m": 2 * 60_000, "1h": 3 * 60_000, "4h": 10 * 60_000, "1d": 30 * 60_000, "1w": 60 * 60_000 };

export async function getChart(id: string, timeframe: Timeframe): Promise<ChartSeries> {
  const supported = supportedTimeframes(id);
  if (!supported.includes(timeframe)) throw new Error(`Timeframe ${timeframe} not supported for this asset`);

  if (id.startsWith("cg:")) {
    // CoinGecko picks granularity by range: 30 days → 4h candles; 365 days → 4-day candles (shown as 1d range).
    const days = timeframe === "4h" ? 30 : 365;
    const candles = await sharedCached(`cg:ohlc:${id}:${days}`, 5 * 60_000, () => cgOhlc(id.slice(3), days));
    return { provider: "coingecko", timeframe, candles, supported };
  }
  if (birdeyeConfigured()) {
    const candles = await sharedCached(`be:ohlcv:${id}:${timeframe}`, 60_000, () => beOhlcv(id, timeframe));
    return { provider: "birdeye", timeframe, candles, supported };
  }
  let pool: string | null = null;
  try {
    pool = await poolOf(id);
    if (!pool) return { provider: "geckoterminal", timeframe, candles: [], supported };
    const from = pool;
    // Longer candles change slowly: cache them longer so the keyless provider (~30 calls/min, shared IPs) is asked less.
    const candles = await sharedCached(`gt:ohlcv:${from}:${timeframe}`, GT_TTL[timeframe] ?? 60_000, () => gtOhlcv(from, timeframe, id));
    return { provider: "geckoterminal", timeframe, candles, supported, pool };
  } catch (e) {
    // Rate-limited or unreachable from our shared egress, with no saved copy: let the browser ask the same public API.
    if (unreachable(e)) return { provider: "geckoterminal", timeframe, candles: [], supported, pool: pool ?? undefined, clientFetch: true };
    throw e;
  }
}

export function providerHealth(): ProviderHealth[] {
  const env = serverEnv();
  return [
    getHealth("jupiter", true, env.jupiterApiKey ? "API key configured" : "Keyless lite-api (rate limited)"),
    getHealth("coingecko", true, coingeckoConfigured() ? "API key configured" : "Keyless — heavily rate limited; set COINGECKO_API_KEY"),
    getHealth("dexscreener", true),
    getHealth("geckoterminal", true),
    getHealth("birdeye", birdeyeConfigured(), birdeyeConfigured() ? undefined : "Optional — set BIRDEYE_API_KEY"),
    getHealth("helius", !!env.heliusApiKey, env.heliusApiKey ? undefined : "Optional — set HELIUS_API_KEY for faster RPC and NFT data"),
    getHealth("solana-rpc", true),
  ];
}

export type { MarketToken, Timeframe };
