export type ProviderId = "jupiter" | "coingecko" | "dexscreener" | "geckoterminal" | "birdeye" | "helius" | "solana-rpc";

export interface MarketToken {
  /** Solana mint address, or "cg:<coingecko-id>" for non-Solana majors */
  id: string;
  chain: "solana" | "external";
  symbol: string;
  name: string;
  icon: string | null;
  priceUsd: number | null;
  change1h: number | null;
  change24h: number | null;
  volume24h: number | null;
  marketCap: number | null;
  fdv: number | null;
  liquidity: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  holders: number | null;
  rank: number | null;
  verified: boolean;
  organicScore: number | null;
  decimals: number | null;
  tokenProgram: string | null;
  mintAuthority: string | null | undefined; // undefined = unknown, null = revoked
  freezeAuthority: string | null | undefined;
  buys24h: number | null;
  sells24h: number | null;
  traders24h: number | null;
  createdAt: string | null;
  launchpad: string | null;
  tags: string[];
  source: ProviderId;
}

export interface MarketPair {
  dex: string;
  pairAddress: string;
  url: string;
  baseSymbol: string;
  quoteSymbol: string;
  quoteAddress: string;
  priceUsd: number | null;
  liquidityUsd: number | null;
  volume24h: number | null;
  buys24h: number | null;
  sells24h: number | null;
  createdAt: number | null;
  labels: string[];
}

/** One trade as the market-data provider reports it. Third-party data: the explorer is the proof. */
/** `clientFetch`: as in ChartSeries, the browser should ask the provider itself. */
export type TokenTrades = { pool: string | null; trades: TokenTrade[]; clientFetch?: boolean };
export type TokenTrade = { signature: string; kind: "buy" | "sell"; amount: number; usd: number | null; wallet: string; time: string };

export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d" | "1w" | "1M";
export const ALL_TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d", "1w", "1M"];

export interface Candle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface ChartSeries {
  provider: ProviderId;
  timeframe: Timeframe;
  candles: Candle[];
  supported: Timeframe[];
  pool?: string;
  /** The server could not reach the provider (rate limit on shared egress): the browser should ask it directly. */
  clientFetch?: boolean;
}

export interface ProviderHealth {
  id: ProviderId;
  configured: boolean;
  ok: boolean | null;
  lastError: string | null;
  lastCheckedAt: string | null;
  note?: string;
}
