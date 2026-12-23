import "server-only";
import { getPairs } from "@/lib/market";
import { fetchJson } from "@/lib/market/http";
import { GT_ACCEPT } from "@/lib/market/gt-ohlcv";
import type { TokenTrade } from "@/lib/market/types";

type GtTrades = { data?: { attributes?: { tx_hash?: string; tx_from_address?: string; kind?: string; from_token_amount?: string; to_token_amount?: string; volume_in_usd?: string; block_timestamp?: string } }[] };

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

/** Latest trades of a token in its largest pool (GeckoTerminal, third-party data). */
export async function tokenTrades(mint: string): Promise<{ pool: string | null; trades: TokenTrade[] }> {
  const pool = (await getPairs(mint)).pairs[0]?.pairAddress ?? null;
  if (!pool) return { pool: null, trades: [] };
  const url = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/trades?token=${mint}`;
  return { pool, trades: parseTrades(await fetchJson<GtTrades>("geckoterminal", url, { headers: { Accept: GT_ACCEPT } })).slice(0, 25) };
}
