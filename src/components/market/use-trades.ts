"use client";
import { useEffect, useState } from "react";
import { useApi } from "@/lib/client/use-fetch";
import { gtDirect, gtDirectPool } from "@/lib/client/gt-direct";
import { gtTradesUrl, parseTrades, type GtTrades } from "@/lib/market/gt-ohlcv";
import type { TokenTrades } from "@/lib/market/types";

/**
 * Latest trades of a token. When the provider refuses the site's shared address, the server says so and this browser
 * asks the same public API itself, as the price chart does (BUG-092). Same data, same provider.
 */
export function useTrades(path: string | null, mint: string | null) {
  const { data: read, error, refresh } = useApi<TokenTrades>(path, { refreshMs: 60_000 });
  const [direct, setDirect] = useState<{ mint: string; data?: TokenTrades; error?: Error } | null>(null);
  useEffect(() => {
    if (!read?.clientFetch || !mint) return;
    const ctl = new AbortController();
    gtDirectPool(mint, read.pool, ctl.signal)
      .then(async (pool) => ({ pool, trades: pool ? await gtDirect(gtTradesUrl(pool, mint), (b) => parseTrades(b as GtTrades).slice(0, 25), ctl.signal) : [] }))
      .then((data) => setDirect({ mint, data }))
      .catch((e: Error) => { if (e.name !== "AbortError") setDirect((d) => ({ mint, data: d?.mint === mint ? d.data : undefined, error: e })); });
    return () => ctl.abort();
  }, [read, mint]);
  if (!read?.clientFetch) return { data: read, error, refresh };
  const now = direct?.mint === mint ? direct : null;
  return { data: now?.data ?? null, error: now?.data ? null : now?.error ?? null, refresh: () => { setDirect(null); refresh(); } };
}
