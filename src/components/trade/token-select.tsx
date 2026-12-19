"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { BadgeCheck, ChevronDown, Search } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { TokenIcon } from "@/components/market/token-icon";
import { api } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-fetch";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import type { MarketToken } from "@/lib/market/types";

export type TradeToken = { mint: string; symbol: string; name: string; decimals: number; icon: string | null; verified: boolean };
export const toTradeToken = (t: MarketToken): TradeToken | null => (t.chain === "solana" && t.decimals != null ? { mint: t.id, symbol: t.symbol, name: t.name, decimals: t.decimals, icon: t.icon, verified: t.verified } : null);

export function TokenSelect({ value, onChange, exclude }: { value: TradeToken | null; onChange: (t: TradeToken) => void; exclude?: string }) {
  const t = useTranslations("trade");
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<TradeToken[] | null>(null);
  // A failed search is shown as the error, never as "no tokens" or "no market data for this mint" (BUG-019 follow-up):
  // a busy provider must not tell the user that a real token does not exist.
  const [searchError, setSearchError] = useState<string | null>(null);
  const defaults = useApi<{ items: MarketToken[] }>(open ? "/api/market/tokens?category=verified&pageSize=30&sort=volume24h" : null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- debounced remote search; clears results for short queries
    if (q.trim().length < 2) { setResults(null); setSearchError(null); return; }
    let live = true; // an answer for an older query must not overwrite a newer one
    const h = setTimeout(() => {
      api<{ items: MarketToken[] }>(`/api/market/search?q=${encodeURIComponent(q.trim())}`)
        .then((r) => { if (!live) return; setSearchError(null); setResults(r.items.map(toTradeToken).filter((x): x is TradeToken => !!x)); })
        .catch((e) => { if (!live) return; setResults([]); setSearchError((e as Error)?.message || String(e)); });
    }, 300);
    return () => { live = false; clearTimeout(h); };
  }, [q]);

  const defaultsFailed = results === null && !defaults.data && !!defaults.error && !defaults.loading;
  const list = (results ?? defaults.data?.items.map(toTradeToken).filter((x): x is TradeToken => !!x) ?? null)?.filter((x) => x.mint !== exclude);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} data-testid="token-select" className="flex shrink-0 items-center gap-2 rounded-full border border-border bg-surface-2 py-1.5 ps-1.5 pe-3 text-sm font-medium hover:border-border-strong">
        {value ? <><TokenIcon src={value.icon} symbol={value.symbol} size={24} />{value.symbol}</> : <span className="ps-2">{t("selectToken")}</span>}
        <ChevronDown className="size-4 text-fg-subtle" />
      </button>
      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setQ(""); setSearchError(null); } }}>
        <DialogContent title={t("selectToken")} className="max-w-md">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchToken")} className="ps-9" data-testid="token-search" />
          </div>
          {searchError && <p role="alert" className="mb-2 rounded-xl border border-warning/30 bg-warning/8 px-3 py-2.5 text-sm text-warning" data-testid="token-search-error">{searchError}</p>}
          {!searchError && isValidSolanaAddress(q.trim()) && results?.length === 0 && <p className="mb-2 text-xs text-fg-muted">{t("unknownMint")}</p>}
          <ul className="-mx-2 max-h-[55vh] overflow-y-auto scrollbar-thin" role="listbox">
            {defaultsFailed ? <li data-testid="token-list-error"><ErrorState className="mx-2 py-6" message={defaults.error!.message} onRetry={defaults.refresh} /></li> : !list ? Array.from({ length: 6 }, (_, i) => <li key={i} className="p-2"><Skeleton className="h-10" /></li>) : !list.length ? (searchError ? null : <li className="p-4 text-center text-sm text-fg-muted">{t("noResults")}</li>) : list.map((tk) => (
              <li key={tk.mint}>
                <button type="button" role="option" aria-selected={value?.mint === tk.mint} onClick={() => { onChange(tk); setOpen(false); setQ(""); }} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-start hover:bg-surface-2">
                  <TokenIcon src={tk.icon} symbol={tk.symbol} size={32} />
                  <span className="min-w-0 flex-1"><span className="flex items-center gap-1 font-medium">{tk.symbol}{tk.verified && <BadgeCheck className="size-3.5 text-signal" aria-label={t("verified")} />}</span><span className="block truncate text-xs text-fg-muted">{tk.name}</span></span>
                  <span className="font-mono text-[11px] text-fg-subtle">{tk.mint.slice(0, 4)}…{tk.mint.slice(-4)}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] leading-relaxed text-fg-subtle">{t("verifiedNote")}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
