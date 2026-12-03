import { fetchJson } from "../http";
import type { MarketPair } from "../types";

interface DsPair {
  chainId: string;
  dexId: string;
  url: string;
  pairAddress: string;
  labels?: string[];
  baseToken: { address: string; name: string; symbol: string };
  quoteToken: { address: string; name: string; symbol: string };
  priceUsd?: string;
  txns?: { h24?: { buys: number; sells: number } };
  volume?: { h24?: number };
  liquidity?: { usd?: number };
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
  info?: { imageUrl?: string; websites?: { url: string }[]; socials?: { type: string; url: string }[] };
}

export function normalizePair(p: DsPair): MarketPair {
  return {
    dex: p.dexId,
    pairAddress: p.pairAddress,
    url: p.url,
    baseSymbol: p.baseToken.symbol,
    quoteSymbol: p.quoteToken.symbol,
    quoteAddress: p.quoteToken.address,
    priceUsd: p.priceUsd ? Number(p.priceUsd) : null,
    liquidityUsd: p.liquidity?.usd ?? null,
    volume24h: p.volume?.h24 ?? null,
    buys24h: p.txns?.h24?.buys ?? null,
    sells24h: p.txns?.h24?.sells ?? null,
    createdAt: p.pairCreatedAt ?? null,
    labels: p.labels ?? [],
  };
}

/** All Solana pairs for a token mint, sorted by liquidity. */
export async function dsPairsForToken(mint: string) {
  const data = await fetchJson<DsPair[]>("dexscreener", `https://api.dexscreener.com/token-pairs/v1/solana/${mint}`);
  const pairs = (Array.isArray(data) ? data : []).filter((p) => p.chainId === "solana");
  pairs.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
  return { pairs: pairs.map(normalizePair), info: pairs[0]?.info ?? null };
}

interface DsBoost { chainId: string; tokenAddress: string; totalAmount?: number; amount?: number }

export async function dsTopBoostedSolana(limit = 30) {
  const data = await fetchJson<DsBoost[]>("dexscreener", "https://api.dexscreener.com/token-boosts/top/v1");
  return data.filter((d) => d.chainId === "solana").slice(0, limit).map((d) => d.tokenAddress);
}
