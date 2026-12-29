import "server-only";
import { poolOf, unreachable } from "@/lib/market";
import { sharedCached } from "@/lib/market/cache";
import { fetchJson } from "@/lib/market/http";
import { GT_ACCEPT, gtTradesUrl, parseTrades, type GtTrades } from "@/lib/market/gt-ohlcv";
import type { TokenTrades } from "@/lib/market/types";

/**
 * Latest trades of a token in its largest pool (GeckoTerminal, third-party data), kept for a minute for everybody.
 * When the provider refuses the site's shared address and nothing is saved, the browser is told to ask it (BUG-092).
 */
export async function tokenTrades(mint: string): Promise<TokenTrades> {
  let pool: string | null = null;
  try {
    pool = await poolOf(mint);
    if (!pool) return { pool: null, trades: [] };
    const url = gtTradesUrl(pool, mint);
    const trades = await sharedCached(`gt:trades:${pool}:${mint}`, 60_000, async () => parseTrades(await fetchJson<GtTrades>("geckoterminal", url, { headers: { Accept: GT_ACCEPT } })).slice(0, 25));
    return { pool, trades };
  } catch (e) {
    if (unreachable(e)) return { pool, trades: [], clientFetch: true };
    throw e;
  }
}
