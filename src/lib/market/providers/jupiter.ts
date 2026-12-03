import { fetchJson } from "../http";
import type { MarketToken } from "../types";
import { serverEnv } from "@/lib/env";

/** Jupiter Tokens API v2 + Price API v3. lite-api (keyless) or api.jup.ag with JUPITER_API_KEY. */
function base() {
  return serverEnv().jupiterApiKey ? "https://api.jup.ag" : "https://lite-api.jup.ag";
}
function headers(): HeadersInit {
  const k = serverEnv().jupiterApiKey;
  return k ? { "x-api-key": k } : {};
}

export interface JupToken {
  id: string;
  name: string;
  symbol: string;
  icon?: string;
  decimals: number;
  circSupply?: number;
  totalSupply?: number;
  tokenProgram?: string;
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  holderCount?: number;
  fdv?: number;
  mcap?: number;
  usdPrice?: number;
  liquidity?: number;
  stats1h?: { priceChange?: number };
  stats24h?: { priceChange?: number; buyVolume?: number; sellVolume?: number; numBuys?: number; numSells?: number; numTraders?: number };
  organicScore?: number;
  isVerified?: boolean;
  tags?: string[];
  createdAt?: string;
  launchpad?: string;
  firstPool?: { id: string; createdAt: string };
  audit?: { mintAuthorityDisabled?: boolean; freezeAuthorityDisabled?: boolean; topHoldersPercentage?: number; devMints?: number };
}

export function normalizeJupToken(t: JupToken): MarketToken {
  const vol = t.stats24h ? (t.stats24h.buyVolume ?? 0) + (t.stats24h.sellVolume ?? 0) : null;
  const mintAuth = "mintAuthority" in t ? (t.mintAuthority ?? null) : t.audit?.mintAuthorityDisabled ? null : undefined;
  const freezeAuth = "freezeAuthority" in t ? (t.freezeAuthority ?? null) : t.audit?.freezeAuthorityDisabled ? null : undefined;
  return {
    id: t.id,
    chain: "solana",
    symbol: t.symbol,
    name: t.name,
    icon: t.icon ?? null,
    priceUsd: t.usdPrice ?? null,
    change1h: t.stats1h?.priceChange ?? null,
    change24h: t.stats24h?.priceChange ?? null,
    volume24h: vol,
    marketCap: t.mcap ?? null,
    fdv: t.fdv ?? null,
    liquidity: t.liquidity ?? null,
    circulatingSupply: t.circSupply ?? null,
    totalSupply: t.totalSupply ?? null,
    holders: t.holderCount ?? null,
    rank: null,
    verified: !!t.isVerified,
    organicScore: t.organicScore ?? null,
    decimals: t.decimals ?? null,
    tokenProgram: t.tokenProgram ?? null,
    mintAuthority: mintAuth,
    freezeAuthority: freezeAuth,
    buys24h: t.stats24h?.numBuys ?? null,
    sells24h: t.stats24h?.numSells ?? null,
    traders24h: t.stats24h?.numTraders ?? null,
    createdAt: t.createdAt ?? t.firstPool?.createdAt ?? null,
    launchpad: t.launchpad ?? null,
    tags: t.tags ?? [],
    source: "jupiter",
  };
}

export type JupCategory = "toptrending" | "toptraded" | "toporganicscore";
export type JupInterval = "5m" | "1h" | "6h" | "24h";

export async function jupCategory(category: JupCategory, interval: JupInterval = "24h", limit = 100) {
  const data = await fetchJson<JupToken[]>("jupiter", `${base()}/tokens/v2/${category}/${interval}?limit=${limit}`, { headers: headers() });
  return data.map(normalizeJupToken);
}

export async function jupRecent(limit = 50) {
  const data = await fetchJson<JupToken[]>("jupiter", `${base()}/tokens/v2/recent?limit=${limit}`, { headers: headers() });
  return data.map(normalizeJupToken);
}

export async function jupVerified() {
  const data = await fetchJson<JupToken[]>("jupiter", `${base()}/tokens/v2/tag?query=verified`, { headers: headers(), timeoutMs: 15_000 });
  return data.map(normalizeJupToken);
}

/** Search by name, symbol, or mint address(es) (comma-separated, max 100). */
export async function jupSearch(query: string) {
  const data = await fetchJson<JupToken[]>("jupiter", `${base()}/tokens/v2/search?query=${encodeURIComponent(query)}`, { headers: headers() });
  return data.map(normalizeJupToken);
}

export async function jupTokensByMints(mints: string[]) {
  const out: MarketToken[] = [];
  for (let i = 0; i < mints.length; i += 100) {
    out.push(...(await jupSearch(mints.slice(i, i + 100).join(","))));
  }
  return out;
}

export async function jupPrices(mints: string[]): Promise<Record<string, { usdPrice: number; priceChange24h: number | null; decimals: number }>> {
  const out: Record<string, { usdPrice: number; priceChange24h: number | null; decimals: number }> = {};
  for (let i = 0; i < mints.length; i += 50) {
    const chunk = mints.slice(i, i + 50);
    const data = await fetchJson<Record<string, { usdPrice: number; priceChange24h?: number; decimals: number } | null>>(
      "jupiter", `${base()}/price/v3?ids=${chunk.join(",")}`, { headers: headers() },
    );
    for (const [k, v] of Object.entries(data)) if (v && Number.isFinite(v.usdPrice)) out[k] = { usdPrice: v.usdPrice, priceChange24h: v.priceChange24h ?? null, decimals: v.decimals };
  }
  return out;
}

export function jupiterBase() {
  return base();
}
export function jupiterHeaders() {
  return headers();
}
