import { fetchJson } from "../http";
import { ratesPerUsd, type FxRates } from "@/lib/currencies";
import type { Candle, MarketToken } from "../types";
import { serverEnv } from "@/lib/env";

/** Majors are tracked through CoinGecko (BTC, ETH, BNB are not native Solana assets). */
export const MAJORS: { cgId: string; solanaMint?: string }[] = [
  { cgId: "bitcoin" },
  { cgId: "ethereum" },
  { cgId: "solana", solanaMint: "So11111111111111111111111111111111111111112" },
  { cgId: "binancecoin" },
  { cgId: "tether", solanaMint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" },
  { cgId: "usd-coin", solanaMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
];

function cfg() {
  const { coingeckoApiKey: key, coingeckoPro } = serverEnv();
  if (key && coingeckoPro) return { base: "https://pro-api.coingecko.com/api/v3", headers: { "x-cg-pro-api-key": key } };
  if (key) return { base: "https://api.coingecko.com/api/v3", headers: { "x-cg-demo-api-key": key } };
  return { base: "https://api.coingecko.com/api/v3", headers: {} as Record<string, string> };
}

interface CgMarket {
  id: string;
  symbol: string;
  name: string;
  image: string;
  current_price: number | null;
  market_cap: number | null;
  market_cap_rank: number | null;
  fully_diluted_valuation: number | null;
  total_volume: number | null;
  price_change_percentage_24h: number | null;
  price_change_percentage_1h_in_currency?: number | null;
  circulating_supply: number | null;
  total_supply: number | null;
}

export function normalizeCg(m: CgMarket): MarketToken {
  return {
    id: `cg:${m.id}`,
    chain: "external",
    symbol: m.symbol.toUpperCase(),
    name: m.name,
    icon: m.image,
    priceUsd: m.current_price,
    change1h: m.price_change_percentage_1h_in_currency ?? null,
    change24h: m.price_change_percentage_24h,
    volume24h: m.total_volume,
    marketCap: m.market_cap,
    fdv: m.fully_diluted_valuation,
    liquidity: null,
    circulatingSupply: m.circulating_supply,
    totalSupply: m.total_supply,
    holders: null,
    rank: m.market_cap_rank,
    verified: true,
    organicScore: null,
    decimals: null,
    tokenProgram: null,
    mintAuthority: undefined,
    freezeAuthority: undefined,
    buys24h: null,
    sells24h: null,
    traders24h: null,
    createdAt: null,
    launchpad: null,
    tags: [],
    source: "coingecko",
  };
}

export async function cgMarkets(ids: string[]) {
  const { base, headers } = cfg();
  const data = await fetchJson<CgMarket[]>(
    "coingecko",
    `${base}/coins/markets?vs_currency=usd&ids=${ids.join(",")}&price_change_percentage=1h&sparkline=false`,
    { headers },
  );
  return data.map(normalizeCg);
}

/** OHLC: CoinGecko chooses granularity by range (1-2d → 30m, 3-30d → 4h, 31d+ → 4d). */
export async function cgOhlc(id: string, days: 1 | 7 | 14 | 30 | 90 | 180 | 365): Promise<Candle[]> {
  const { base, headers } = cfg();
  const data = await fetchJson<[number, number, number, number, number][]>("coingecko", `${base}/coins/${id}/ohlc?vs_currency=usd&days=${days}`, { headers });
  return data.map(([t, o, h, l, c]) => ({ time: Math.floor(t / 1000), open: o, high: h, low: l, close: c }));
}

export function coingeckoConfigured() {
  return !!serverEnv().coingeckoApiKey;
}

export async function cgFxRates(): Promise<FxRates> {
  const { base, headers } = cfg();
  const data = await fetchJson<{ rates?: Record<string, { value?: unknown }> }>("coingecko", `${base}/exchange_rates`, { headers });
  return { rates: ratesPerUsd(data.rates ?? {}), fetchedAt: new Date().toISOString() };
}
