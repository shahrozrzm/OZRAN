"use client";
import { useState } from "react";
import { useUsd } from "@/lib/client/use-usd";
import { useLocale, useTranslations } from "next-intl";
import { Star, BadgeCheck, ArrowUpDown, ArrowDown, ArrowUp } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { TokenIcon } from "./token-icon";
import { ChangePill, Skeleton } from "@/components/ui/misc";
import { cn, formatNumber } from "@/lib/utils";
import type { MarketToken } from "@/lib/market/types";

export type SortState = { key: string; dir: "asc" | "desc" } | null;
/** Optional columns the user can show or hide (price and 24h are always shown). */
export const OPTIONAL_COLUMNS = ["change1h", "volume24h", "liquidity", "marketCap", "fdv", "holders", "traders24h"] as const;
export type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number];
export const DEFAULT_COLUMNS: OptionalColumn[] = ["change1h", "volume24h", "liquidity", "marketCap", "holders"];

/** Returns "up"/"down" for rows whose price changed since the previous list (for a brief flash). Derived state, updated during render. */
function usePriceFlash(items: MarketToken[] | null) {
  const [st, setSt] = useState<{ items: MarketToken[] | null; prices: Map<string, number>; flash: Map<string, "up" | "down"> }>({ items: null, prices: new Map(), flash: new Map() });
  if (items !== st.items) {
    const flash = new Map<string, "up" | "down">();
    const prices = new Map(st.prices);
    for (const tk of items ?? []) {
      const old = st.prices.get(tk.id);
      if (old != null && tk.priceUsd != null && tk.priceUsd !== old) flash.set(tk.id, tk.priceUsd > old ? "up" : "down");
      if (tk.priceUsd != null) prices.set(tk.id, tk.priceUsd);
    }
    setSt({ items, prices, flash });
    return flash;
  }
  return st.flash;
}

export function MarketTable({ items, loading, favorites, onToggleFavorite, sort, onSort, compact, rows = 10, columns = DEFAULT_COLUMNS }: {
  items: MarketToken[] | null;
  loading?: boolean;
  favorites?: Set<string>;
  onToggleFavorite?: (id: string) => void;
  sort?: SortState;
  onSort?: (key: string) => void;
  compact?: boolean;
  rows?: number;
  columns?: readonly OptionalColumn[];
}) {
  const t = useTranslations("market");
  const locale = useLocale();
  const usd = useUsd();
  const cols: { key: string; label: string; sortable?: boolean; hideCompact?: boolean; optional?: boolean }[] = [
    { key: "priceUsd", label: t("price"), sortable: true },
    { key: "change1h", label: "1h", sortable: true, hideCompact: true, optional: true },
    { key: "change24h", label: "24h", sortable: true },
    { key: "volume24h", label: t("volume24h"), sortable: true, optional: true },
    { key: "liquidity", label: t("liquidity"), sortable: true, hideCompact: true, optional: true },
    { key: "marketCap", label: t("marketCap"), sortable: true, optional: true },
    { key: "fdv", label: t("fdv"), sortable: true, hideCompact: true, optional: true },
    { key: "holders", label: t("holders"), sortable: true, hideCompact: true, optional: true },
    { key: "traders24h", label: t("traders24h"), sortable: true, hideCompact: true, optional: true },
  ];
  const visible = cols.filter((c) => (!compact || !c.hideCompact) && (!c.optional || (columns as readonly string[]).includes(c.key)));
  const flash = usePriceFlash(items);

  const head = (c: (typeof cols)[number]) => (
    <th key={c.key} scope="col" aria-sort={sort?.key === c.key ? (sort.dir === "desc" ? "descending" : "ascending") : undefined} className="px-3 py-3 text-end text-xs font-medium text-fg-subtle">
      {c.sortable && onSort ? (
        <button onClick={() => onSort(c.key)} className={cn("-my-2 inline-flex min-h-8 items-center gap-1 hover:text-fg", sort?.key === c.key && "text-fg")}>
          {c.label} {sort?.key === c.key ? (sort.dir === "desc" ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />) : <ArrowUpDown className="size-3 opacity-50" />}
        </button>
      ) : c.label}
    </th>
  );

  const cell = (tk: MarketToken, key: string) => {
    switch (key) {
      case "priceUsd": return <span dir="ltr">{usd(tk.priceUsd)}</span>;
      case "change1h": return <ChangePill value={tk.change1h} locale={locale} />;
      case "change24h": return <ChangePill value={tk.change24h} locale={locale} />;
      case "volume24h": return <span dir="ltr">{usd(tk.volume24h, { compact: true })}</span>;
      case "liquidity": return <span dir="ltr">{usd(tk.liquidity, { compact: true })}</span>;
      case "marketCap": return <span dir="ltr">{usd(tk.marketCap, { compact: true })}</span>;
      case "fdv": return <span dir="ltr">{usd(tk.fdv, { compact: true })}</span>;
      case "holders": return formatNumber(tk.holders, locale, { compact: true, maxFrac: 1 });
      case "traders24h": return formatNumber(tk.traders24h, locale, { compact: true, maxFrac: 1 });
    }
  };

  return (
    <>
      {/* Desktop / tablet table */}
      <div className="hidden overflow-x-auto rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:block" tabIndex={0} role="region" aria-label={t("title")}>
        <table className={cn("w-full text-sm", compact ? "min-w-[560px] [&_:is(td,th)]:px-2 [&_:is(td,th):last-child]:pe-4" : "min-w-[720px]")}>
          <thead className="border-b border-border">
            <tr>
              <th scope="col" className="w-10 px-3 py-3 text-start text-xs font-medium text-fg-subtle">#</th>
              <th scope="col" className="px-3 py-3 text-start text-xs font-medium text-fg-subtle">{t("token")}</th>
              {visible.map(head)}
              {onToggleFavorite && <th scope="col" className="w-10"><span className="sr-only">{t("favorite")}</span></th>}
            </tr>
          </thead>
          <tbody>
            {loading && !items && Array.from({ length: rows }).map((_, i) => (
              <tr key={i} className="h-[61px] border-b border-border last:border-0">
                <td className="px-3 py-3.5"><Skeleton className="h-3 w-4" /></td>
                <td className="px-3 py-3.5"><div className="flex items-center gap-3"><Skeleton className="size-7 rounded-full" /><Skeleton className="h-3 w-28" /></div></td>
                {visible.map((c) => <td key={c.key} className="px-3 py-3.5"><Skeleton className="ms-auto h-3 w-14" /></td>)}
                {onToggleFavorite && <td />}
              </tr>
            ))}
            {items?.map((tk, i) => (
              <tr key={tk.id} className="group border-b border-border transition-colors last:border-0 hover:bg-surface-2/60">
                <td className="px-3 py-3 text-xs text-fg-subtle tabular">{formatNumber(tk.rank ?? i + 1, locale)}</td>
                <td className="px-3 py-3">
                  <Link href={`/app/market/${tk.id}`} className="flex min-w-0 items-center gap-3">
                    <TokenIcon src={tk.icon} symbol={tk.symbol} />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1 font-medium">
                        <span className="truncate">{tk.symbol}</span>
                        {tk.verified && <BadgeCheck className="size-3.5 shrink-0 text-signal" aria-label={t("verified")} />}
                      </span>
                      <span className="block max-w-[200px] truncate text-xs text-fg-subtle">{tk.name}</span>
                    </span>
                  </Link>
                </td>
                {visible.map((c) => <td key={c.key} className={cn("px-3 py-3 text-end tabular", c.key === "priceUsd" && flash.get(tk.id) && `flash-${flash.get(tk.id)}`)}>{c.key === "priceUsd" ? <span key={tk.priceUsd ?? ""} className="inline-block">{cell(tk, c.key)}</span> : cell(tk, c.key)}</td>)}
                {onToggleFavorite && (
                  <td className="px-2 py-3 text-end">
                    <button onClick={() => onToggleFavorite(tk.id)} aria-label={t("favorite")} aria-pressed={favorites?.has(tk.id)} className="hit rounded-md p-1.5 text-fg-subtle hover:text-accent">
                      <Star className={cn("size-4", favorites?.has(tk.id) && "fill-accent text-accent")} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile list — designed separately rather than a shrunk table */}
      <ul className="divide-y divide-border md:hidden">
        {/* As many and as high as the rows to come: a shorter list would lose the place of somebody who comes back. */}
        {loading && !items && Array.from({ length: rows }).map((_, i) => (
          <li key={i} className="flex h-16 items-center gap-3 px-4 py-3"><Skeleton className="size-9 rounded-full" /><Skeleton className="h-3 w-24" /><Skeleton className="ms-auto h-3 w-16" /></li>
        ))}
        {items?.map((tk) => (
          <li key={tk.id} className="flex items-center gap-3 px-4 py-3">
            <Link href={`/app/market/${tk.id}`} className="flex min-w-0 flex-1 items-center gap-3">
              <TokenIcon src={tk.icon} symbol={tk.symbol} size={36} />
              <span className="min-w-0">
                <span className="flex items-center gap-1 font-medium">{tk.symbol}{tk.verified && <BadgeCheck className="size-3.5 text-signal" />}</span>
                <span className="block text-xs text-fg-subtle" dir="ltr">{t("mcapShort")} {usd(tk.marketCap, { compact: true })}</span>
              </span>
              <span className="ms-auto text-end">
                <span key={tk.priceUsd ?? ""} className={cn("block rounded text-sm tabular", flash.get(tk.id) && `flash-${flash.get(tk.id)}`)} dir="ltr">{usd(tk.priceUsd)}</span>
                <span className="block text-xs"><ChangePill value={tk.change24h} locale={locale} /></span>
              </span>
            </Link>
            {onToggleFavorite && (
              <button onClick={() => onToggleFavorite(tk.id)} aria-label={t("favorite")} className="hit p-1 text-fg-subtle">
                <Star className={cn("size-4", favorites?.has(tk.id) && "fill-accent text-accent")} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
