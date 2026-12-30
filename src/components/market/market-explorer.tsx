"use client";
import { deviceStore } from "@/lib/client/device-store";
import { useEffect, useMemo, useRef, useState } from "react";
import { useUsd } from "@/lib/client/use-usd";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Search, ChevronLeft, ChevronRight, Star, SlidersHorizontal, LayoutList, LayoutGrid, Grid3x3, Columns3, Download, RefreshCw, X, TrendingUp, TrendingDown, BadgeCheck } from "lucide-react";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Dropdown, DropdownContent, DropdownLabel, DropdownTrigger } from "@/components/ui/dropdown";
import { EmptyState, ErrorState, Notice, Skeleton, Switch, Tabs, TabsList, TabsTrigger, ChangePill } from "@/components/ui/misc";
import { MarketTable, DEFAULT_COLUMNS, OPTIONAL_COLUMNS, type OptionalColumn, type SortState } from "./market-table";
import { TokenIcon } from "./token-icon";
import { MoversTicker } from "@/components/overview/market-pulse";
import { saveFile } from "@/lib/client/save-file";
import { useApi } from "@/lib/client/use-fetch";
import { useFavorites } from "@/lib/client/use-favorites";
import { useAuth } from "@/components/providers/auth-provider";
import { useMarketBatch } from "@/lib/client/use-market-batch";
import { csvCell } from "@/lib/csv-cell";
import { cn, formatNumber } from "@/lib/utils";
import type { MarketToken } from "@/lib/market/types";

const CATEGORIES = ["top", "trending", "majors", "new", "verified", "organic", "boosted", "favorites"] as const;
type Summary = {
  count: number; gainers: number; losers: number; unknownChange: number; medianChange24h: number | null;
  totalVolume24h: number | null; volumeReported: number;
  topGainer: { id: string; symbol: string; icon: string | null; change24h: number | null } | null;
  topLoser: { id: string; symbol: string; icon: string | null; change24h: number | null } | null;
};
type Res = { items: MarketToken[]; total: number; summary?: Summary; page: number; pageSize: number; degraded: boolean; fetchedAt: string };
type View = "table" | "cards" | "heatmap";
type Opts = { view: View; columns: OptionalColumn[]; pageSize: number };
const OPTS_KEY = "ozran.market";
const SORTS = ["marketCap", "volume24h", "change24h", "change1h", "liquidity", "priceUsd", "holders", "createdAt"] as const;

function useMarketOpts() {
  const [opts, setOpts] = useState<Opts>({ view: "table", columns: DEFAULT_COLUMNS, pageSize: 25 });
  useEffect(() => {
    try {
      const s = JSON.parse(deviceStore.getItem(OPTS_KEY) ?? "{}") as Partial<Opts>;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate saved view options after mount
      setOpts((o) => ({
        view: s.view === "cards" || s.view === "heatmap" ? s.view : o.view,
        columns: Array.isArray(s.columns) ? s.columns.filter((c): c is OptionalColumn => (OPTIONAL_COLUMNS as readonly string[]).includes(c)) : o.columns,
        pageSize: [25, 50, 100].includes(Number(s.pageSize)) ? Number(s.pageSize) : o.pageSize,
      }));
    } catch {}
  }, []);
  const update = (p: Partial<Opts>) => setOpts((o) => { const n = { ...o, ...p }; deviceStore.setItem(OPTS_KEY, JSON.stringify(n)); return n; });
  return [opts, update] as const;
}

function FavoritesView({ favorites, toggle, columns, failed, retry }: { failed: boolean; retry: () => void; favorites: Set<string>; toggle: (id: string) => void; columns: OptionalColumn[] }) {
  const t = useTranslations("market");
  const { user } = useAuth();
  const tcm = useTranslations("common");
  const tw = useTranslations("watchlists");
  const ids = useMemo(() => [...favorites], [favorites]);
  const market = useMarketBatch(ids);
  if (user && failed && !ids.length) return <ErrorState className="m-5" message={tcm("unavailable")} onRetry={retry} />;
  if (!user || !ids.length) return <EmptyState icon={<Star className="size-5" />} title={t("emptyFavorites")} description={t("emptyFavoritesDesc")} className="m-5" />;
  return <>
    {market.error && <ErrorState className="m-5" message={market.error.message} onRetry={market.refresh} />}
    {(market.items || !market.error) && <MarketTable items={market.items} loading={!market.items} favorites={favorites} onToggleFavorite={toggle} rows={ids.length} columns={columns} />}
    {market.missing.length > 0 && (
      <div className="border-t border-border p-4 text-sm text-fg-muted">
        <p className="mb-2">{tw("noMarketData")}</p>
        <ul className="space-y-1.5">
          {market.missing.map((m) => (
            <li key={m} className="flex items-center justify-between gap-3">
              <Link href={m.startsWith("cg:") ? `/app/market/${encodeURIComponent(m)}` : `/app/scanner/token?address=${m}`} className="font-mono hover:text-accent" dir="ltr">{m.startsWith("cg:") ? m : `${m.slice(0, 6)}…${m.slice(-6)}`}</Link>
              <Button size="sm" variant="ghost" onClick={() => toggle(m)} aria-label={tcm("remove")}><X /></Button>
            </li>
          ))}
        </ul>
      </div>
    )}
  </>;
}

/** Facts about the filtered list (all pages), from provider values only. */
function SummaryStrip({ s, loading }: { s?: Summary; loading: boolean }) {
  const t = useTranslations("market.summary");
  const locale = useLocale();
  const usd = useUsd();
  if (!s) return loading ? <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className={cn("rounded-2xl lg:h-[104px]", i < 2 ? "h-[119px] sm:h-[104px]" : "h-[104px]")} />)}<Skeleton className="col-span-2 -mt-1 h-[33px] sm:h-4 lg:col-span-4" /></div> : null;
  const known = s.gainers + s.losers;
  const upPct = known ? (s.gainers / known) * 100 : 0;
  const mover = (m: Summary["topGainer"], label: string) => (
    <Card className="p-4">
      <p className="text-xs text-fg-muted">{label}</p>
      {m ? (
        <Link href={`/app/market/${m.id}`} className="mt-1.5 block min-w-0 hover:opacity-80">
          <span className="flex min-w-0 items-center gap-2">
            <TokenIcon src={m.icon} symbol={m.symbol} size={22} />
            <span className="min-w-0 truncate font-display font-semibold">{m.symbol}</span>
          </span>
          <span className="mt-1 block text-sm"><ChangePill value={m.change24h} locale={locale} /></span>
        </Link>
      ) : <p className="mt-2 text-sm text-fg-subtle">—</p>}
    </Card>
  );
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="market-summary">
      <Card className="p-4">
        <p className="text-xs text-fg-muted">{t("breadth")}</p>
        <p className="mt-1 flex items-baseline gap-2 font-display text-lg font-semibold tabular">
          <span className="text-positive">{formatNumber(s.gainers, locale)}</span><span className="text-fg-subtle">/</span><span className="text-negative">{formatNumber(s.losers, locale)}</span>
        </p>
        {/* Gainers vs losers share; the numbers above carry the same information as text. */}
        <div className="mt-2 flex h-1.5 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={t("breadthAria", { up: formatNumber(s.gainers, locale), down: formatNumber(s.losers, locale) })}>
          {known > 0 && <span className="rounded-full bg-positive" style={{ width: `${upPct}%` }} />}
          {known > 0 && <span className="flex-1 rounded-full bg-negative" />}
        </div>
      </Card>
      <Card className="p-4">
        <p className="text-xs text-fg-muted">{t("median")}</p>
        <p className="mt-1 font-display text-lg font-semibold"><ChangePill value={s.medianChange24h} locale={locale} /></p>
        <p className="mt-1 text-[11px] text-fg-subtle">{t("ofTokens", { n: formatNumber(s.count - s.unknownChange, locale) })}</p>
      </Card>
      {mover(s.topGainer, t("topGainer"))}
      {mover(s.topLoser, t("topLoser"))}
      <p className="col-span-2 -mt-1 text-[11px] text-fg-subtle lg:col-span-4">
        {t("volume", { v: s.totalVolume24h != null ? usd(s.totalVolume24h, { compact: true }) : "—", n: formatNumber(s.volumeReported, locale), total: formatNumber(s.count, locale) })}
      </p>
    </div>
  );
}

function TokenCards({ items, loading, favorites, toggle }: { items: MarketToken[] | null; loading: boolean; favorites: Set<string>; toggle: (id: string) => void }) {
  const t = useTranslations("market");
  const locale = useLocale();
  const usd = useUsd();
  if (loading && !items) return <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div>;
  return (
    <ul className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="market-cards">
      {items?.map((tk) => (
        <li key={tk.id} className="relative rounded-2xl border border-border bg-surface-2/40 p-4 transition-colors hover:border-border-strong">
          <Link href={`/app/market/${tk.id}`} className="block">
            <div className="flex items-center gap-3">
              <TokenIcon src={tk.icon} symbol={tk.symbol} size={36} />
              <div className="min-w-0">
                <p className="flex items-center gap-1 font-medium"><span className="truncate">{tk.symbol}</span>{tk.verified && <BadgeCheck className="size-3.5 shrink-0 text-signal" aria-label={t("verified")} />}</p>
                <p className="truncate text-xs text-fg-subtle">{tk.name}</p>
              </div>
            </div>
            <div className="mt-3 flex items-end justify-between gap-2">
              <span key={tk.priceUsd ?? ""} className="value-tick font-display text-xl font-semibold tabular" dir="ltr">{usd(tk.priceUsd)}</span>
              <span className="text-sm"><ChangePill value={tk.change24h} locale={locale} /></span>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
              <div><dt className="text-fg-subtle">{t("mcapShort")}</dt><dd className="tabular" dir="ltr">{usd(tk.marketCap, { compact: true })}</dd></div>
              <div><dt className="text-fg-subtle">{t("volShort")}</dt><dd className="tabular" dir="ltr">{usd(tk.volume24h, { compact: true })}</dd></div>
              <div><dt className="text-fg-subtle">{t("liqShort")}</dt><dd className="tabular" dir="ltr">{usd(tk.liquidity, { compact: true })}</dd></div>
            </dl>
          </Link>
          <button onClick={() => toggle(tk.id)} aria-label={t("favorite")} aria-pressed={favorites.has(tk.id)} className="hit absolute end-3 top-3 rounded-md p-1.5 text-fg-subtle hover:text-accent">
            <Star className={cn("size-4", favorites.has(tk.id) && "fill-accent text-accent")} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Heatmap: one tile per token, colored by 24h change (diverging: red ← gray → green, capped at ±10%).
 * Every tile also prints its symbol and percentage, so color is never the only carrier.
 */
function Heatmap({ items, loading }: { items: MarketToken[] | null; loading: boolean }) {
  const t = useTranslations("market");
  const usd = useUsd();
  if (loading && !items) return <div className="grid grid-cols-3 gap-1 p-4 sm:grid-cols-5 lg:grid-cols-8">{Array.from({ length: 24 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>;
  const tone = (c: number | null) => {
    if (c == null) return { background: "var(--surface-3)" };
    const a = Math.min(Math.abs(c) / 10, 1);
    if (a < 0.03) return { background: "var(--surface-3)" };
    return { background: `color-mix(in oklab, ${c > 0 ? "var(--positive)" : "var(--negative)"} ${Math.round(18 + a * 62)}%, var(--surface-2))` };
  };
  return (
    <div className="p-4">
      <ul className="grid grid-cols-3 gap-[2px] overflow-hidden rounded-xl sm:grid-cols-5 lg:grid-cols-8" data-testid="market-heatmap">
        {items?.map((tk, i) => (
          <li key={tk.id} className={cn(i < 2 && "col-span-2 row-span-2 sm:col-span-2")}>
            <Link href={`/app/market/${tk.id}`} title={`${tk.name} · ${tk.change24h?.toFixed(2) ?? "—"}%`}
              className="flex h-full min-h-20 flex-col items-center justify-center p-2 text-center transition-[filter] hover:brightness-110" style={tone(tk.change24h)}>
              <span className={cn("max-w-full truncate font-display font-semibold text-fg", i < 2 ? "text-xl" : "text-sm")}>{tk.symbol}</span>
              <span className="text-xs tabular text-fg" dir="ltr">{tk.change24h == null ? "—" : `${tk.change24h > 0 ? "+" : ""}${tk.change24h.toFixed(2)}%`}</span>
              {i < 2 && <span className="mt-1 text-xs tabular text-fg-muted" dir="ltr">{usd(tk.priceUsd)}</span>}
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center justify-center gap-2 text-[11px] text-fg-subtle" aria-label={t("heatLegend")}>
        <span dir="ltr">≤ −10%</span>
        <span className="h-2 w-40 rounded-full" style={{ background: "linear-gradient(90deg, var(--negative), var(--surface-3) 50%, var(--positive))" }} />
        <span dir="ltr">≥ +10%</span>
      </div>
    </div>
  );
}

function toCsv(items: MarketToken[]) {
  const cols = ["symbol", "name", "id", "priceUsd", "change1h", "change24h", "volume24h", "liquidity", "marketCap", "fdv", "holders", "verified", "source"] as const;
  return [cols.join(","), ...items.map((tk) => cols.map((c) => csvCell(tk[c])).join(","))].join("\n");
}

function Ago({ at }: { at?: string }) {
  const t = useTranslations("market");
  const locale = useLocale();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  if (!at) return null;
  const s = Math.max(0, Math.round((now - Date.parse(at)) / 1000));
  return <span className="tabular">{t("updatedAgo", { s: formatNumber(s, locale) })}</span>;
}

/**
 * What was set on the list, kept in the browser's own entry for this page. Somebody who opens a token and goes back finds
 * the same page, search and filters; a new visit starts clean. Next.js keeps such state when it restores an entry.
 */
type Kept = { q: string; interval: string; verifiedOnly: boolean; minLiq: string; minMcap: string; minVol: string; change: "" | "gainers" | "losers"; sort: SortState; at: { of: string; page: number } };
const KEPT = "ozranMarket";
const readKept = (): Partial<Kept> => (typeof window === "undefined" ? null : (window.history.state as Record<string, Kept> | null)?.[KEPT]) ?? {};

export function MarketExplorer() {
  const t = useTranslations("market");
  const locale = useLocale();
  const tc = useTranslations("common");
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const category = (CATEGORIES as readonly string[]).includes(params.get("category") ?? "") ? params.get("category")! : "top";
  const [kept] = useState(readKept);
  const [q, setQ] = useState(kept.q ?? "");
  const [debounced, setDebounced] = useState(q);
  const [interval, setInterval_] = useState(kept.interval ?? "24h");
  const spell = (i: string) => (locale === "en" ? i : new Intl.NumberFormat(locale, { style: "unit", unit: i.endsWith("m") ? "minute" : "hour", unitDisplay: "short" }).format(parseInt(i)));
  const [verifiedOnly, setVerifiedOnly] = useState(kept.verifiedOnly ?? false);
  const [minLiq, setMinLiq] = useState(kept.minLiq ?? "0");
  const [minMcap, setMinMcap] = useState(kept.minMcap ?? "0");
  const [minVol, setMinVol] = useState(kept.minVol ?? "0");
  const [change, setChange] = useState<"" | "gainers" | "losers">(kept.change ?? "");
  const [sort, setSort] = useState<SortState>(kept.sort ?? null);
  const [showFilters, setShowFilters] = useState(false);
  const [opts, setOpts] = useMarketOpts();
  const { favorites, toggle, failed: favFailed, retry: favRetry } = useFavorites();
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => { const id = setTimeout(() => setDebounced(q), 250); return () => clearTimeout(id); }, [q]);
  // A page number belongs to one set of filters: with any other set the list starts at its first page.
  const filters = JSON.stringify([category, debounced, interval, verifiedOnly, minLiq, minMcap, minVol, change, sort, opts.pageSize]);
  const [at, setAt] = useState(kept.at ?? { of: "", page: 1 });
  const page = at.of === filters ? at.page : 1;
  const setPage = (n: number) => setAt({ of: filters, page: n });
  useEffect(() => {
    const now: Kept = { q: debounced, interval, verifiedOnly, minLiq, minMcap, minVol, change, sort, at };
    window.history.replaceState({ ...window.history.state, [KEPT]: now }, "");
  }, [category, debounced, interval, verifiedOnly, minLiq, minMcap, minVol, change, sort, at]);
  // "/" focuses the search box (unless typing somewhere already).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(el.tagName) && !el.isContentEditable) { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const qs = new URLSearchParams({ category, interval, page: String(page), pageSize: String(opts.pageSize) });
  if (debounced) qs.set("q", debounced);
  if (verifiedOnly) qs.set("verified", "true");
  if (minLiq !== "0") qs.set("minLiquidity", minLiq);
  if (minMcap !== "0") qs.set("minMarketCap", minMcap);
  if (minVol !== "0") qs.set("minVolume", minVol);
  if (change) qs.set("change", change);
  if (sort) { qs.set("sort", sort.key); qs.set("dir", sort.dir); }
  const { data, error, stale, loading, refresh } = useApi<Res>(category === "favorites" ? null : `/api/market/tokens?${qs}`, { refreshMs: 30_000 });

  const setCategory = (c: string) => router.replace(`${pathname}?category=${c}`);
  const onSort = (key: string) => setSort((s) => (s?.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const supportsInterval = ["top", "trending", "organic"].includes(category);
  const activeFilters = [verifiedOnly, minLiq !== "0", minMcap !== "0", minVol !== "0"].filter(Boolean).length;
  const resetFilters = () => { setVerifiedOnly(false); setMinLiq("0"); setMinMcap("0"); setMinVol("0"); setChange(""); setQ(""); };
  const exportCsv = () => {
    if (!data?.items.length) return;
    void saveFile(`ozran-market-${category}-p${page}.csv`, toCsv(data.items), "text/csv;charset=utf-8");
  };
  const thresholds = (v: string, set: (v: string) => void, label: string, values: string[]) => (
    <Select value={v} onChange={(e) => set(e.target.value)} aria-label={label} className="w-full">
      <option value="0">{label}: —</option>
      {values.map((x) => <option key={x} value={x}>≥ ${formatNumber(Number(x), locale)}</option>)}
    </Select>
  );
  const views: { v: View; icon: React.ReactNode }[] = [{ v: "table", icon: <LayoutList /> }, { v: "cards", icon: <LayoutGrid /> }, { v: "heatmap", icon: <Grid3x3 /> }];

  return (
    <div className="space-y-4">
      <MoversTicker />
      <Tabs value={category} onValueChange={setCategory}>
        <TabsList>{CATEGORIES.map((c) => <TabsTrigger key={c} value={c}>{t(`categories.${c}`)}</TabsTrigger>)}</TabsList>
      </Tabs>

      {category !== "favorites" && <SummaryStrip s={data?.summary} loading={loading} />}

      {category !== "favorites" && (
        <div className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
              <Input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("filterPlaceholder")} className="pe-9 ps-9" aria-label={t("filterPlaceholder")} data-testid="market-search" />
              {q ? (
                <button onClick={() => setQ("")} aria-label={tc("clear")} className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-1 text-fg-subtle hover:text-fg"><X className="size-4" /></button>
              ) : <kbd className="pointer-events-none absolute end-3 top-1/2 hidden -translate-y-1/2 rounded border border-border px-1.5 text-[10px] text-fg-subtle sm:block">/</kbd>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div role="radiogroup" aria-label={t("changeFilter")} className="flex flex-auto rounded-xl border border-border p-0.5">
                {([["", t("all")], ["gainers", t("gainers")], ["losers", t("losers")]] as const).map(([v, label]) => (
                  <button key={v} role="radio" aria-checked={change === v} onClick={() => setChange(v)}
                    className={cn("flex flex-auto items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs transition-colors", change === v ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>
                    {v === "gainers" && <TrendingUp className="size-3.5 text-positive" />}{v === "losers" && <TrendingDown className="size-3.5 text-negative" />}{label}
                  </button>
                ))}
              </div>
              {supportsInterval && (
                <Select value={interval} onChange={(e) => setInterval_(e.target.value)} className="w-28 text-xs max-sm:flex-1" aria-label={t("interval")}>
                  {["5m", "1h", "6h", "24h"].map((i) => <option key={i} value={i}>{spell(i)}</option>)}
                </Select>
              )}
              <Button variant="secondary" size="sm" className="h-10 max-sm:flex-1" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters} data-testid="market-filters-toggle">
                <SlidersHorizontal /> {t("filters")}{activeFilters > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] text-accent-fg">{activeFilters}</span>}
              </Button>
            </div>
          </div>

          {showFilters && (
            <Card className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="market-filters">
              {thresholds(minLiq, setMinLiq, t("minLiquidity"), ["10000", "100000", "1000000"])}
              {thresholds(minMcap, setMinMcap, t("minMarketCap"), ["1000000", "10000000", "100000000", "1000000000"])}
              {thresholds(minVol, setMinVol, t("minVolume"), ["10000", "100000", "1000000", "10000000"])}
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm text-fg-muted"><Switch checked={verifiedOnly} onCheckedChange={setVerifiedOnly} />{t("verifiedOnly")}</label>
                <Button variant="ghost" size="sm" onClick={resetFilters}>{t("reset")}</Button>
              </div>
            </Card>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 max-sm:w-full">
              <div role="radiogroup" aria-label={t("view")} className="flex rounded-xl border border-border p-0.5">
                {views.map(({ v, icon }) => (
                  <button key={v} role="radio" aria-checked={opts.view === v} aria-label={t(`views.${v}`)} title={t(`views.${v}`)} onClick={() => setOpts({ view: v })} data-testid={`view-${v}`}
                    className={cn("rounded-lg p-2 transition-colors [&_svg]:size-4", opts.view === v ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>{icon}</button>
                ))}
              </div>
              {/* Phones have no sortable table header, so sorting lives here too. */}
              <Select value={sort ? `${sort.key}:${sort.dir}` : ""} onChange={(e) => { const [key, dir] = e.target.value.split(":"); setSort(key ? { key, dir: dir as "asc" | "desc" } : null); }} className="h-9 w-44 text-xs max-sm:flex-1" aria-label={t("sortBy")}>
                <option value="">{t("sortDefault")}</option>
                {SORTS.flatMap((k) => [<option key={`${k}d`} value={`${k}:desc`}>{t(`sort.${k}`)} ↓</option>, <option key={`${k}a`} value={`${k}:asc`}>{t(`sort.${k}`)} ↑</option>])}
              </Select>
            </div>
            <div className="flex items-center gap-1 text-xs text-fg-muted max-sm:w-full">
              <span className="me-auto flex items-center gap-1.5"><span className={cn("size-1.5 rounded-full", error || stale ? "bg-negative" : "bg-positive pulse-glow")} /><Ago at={data?.fetchedAt} /></span>
              <Button variant="ghost" size="icon" onClick={() => refresh()} aria-label={t("refresh")} title={t("refresh")}><RefreshCw className={cn(loading && "animate-spin")} /></Button>
              {opts.view === "table" && (
                <Dropdown>
                  <DropdownTrigger asChild><Button variant="ghost" size="icon" aria-label={t("columns")} title={t("columns")}><Columns3 /></Button></DropdownTrigger>
                  <DropdownContent className="w-56">
                    <DropdownLabel>{t("columns")}</DropdownLabel>
                    {OPTIONAL_COLUMNS.map((c) => (
                      <label key={c} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
                        {t(`col.${c}`)}
                        <Switch checked={opts.columns.includes(c)} onCheckedChange={(on) => setOpts({ columns: on ? OPTIONAL_COLUMNS.filter((x) => x === c || opts.columns.includes(x)) : opts.columns.filter((x) => x !== c) })} />
                      </label>
                    ))}
                  </DropdownContent>
                </Dropdown>
              )}
              <Button variant="ghost" size="icon" onClick={exportCsv} disabled={!data?.items.length} aria-label={t("exportCsv")} title={t("exportCsv")}><Download /></Button>
            </div>
          </div>
        </div>
      )}

      {data?.degraded && <Notice tone="warning">{t("degraded")}</Notice>}

      <Card className="overflow-hidden">
        {category === "favorites" ? <FavoritesView failed={favFailed} retry={favRetry} favorites={favorites} toggle={toggle} columns={opts.columns} /> :
          error ? <ErrorState className="m-5" message={error.message} onRetry={refresh} /> :
          data && data.items.length === 0 ? <EmptyState className="m-5" title={t("empty")} action={<Button variant="secondary" onClick={resetFilters}>{t("reset")}</Button>} /> :
          opts.view === "cards" ? <TokenCards items={data?.items ?? null} loading={loading} favorites={favorites} toggle={toggle} /> :
          opts.view === "heatmap" ? <Heatmap items={data?.items ?? null} loading={loading} /> :
          <MarketTable items={data?.items ?? null} loading={loading} favorites={favorites} onToggleFavorite={toggle} sort={sort} onSort={onSort} rows={opts.pageSize} columns={opts.columns} />}
      </Card>

      {category !== "favorites" && data && data.total > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 text-sm text-fg-muted sm:flex-row">
          <p>{t("showing", { from: formatNumber((data.page - 1) * data.pageSize + 1, locale), to: formatNumber(Math.min(data.page * data.pageSize, data.total), locale), total: formatNumber(data.total, locale) })} · {category === "majors"
            ? <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-fg">{t("source", { source: "CoinGecko" })}</a>
            : t("source", { source: category === "boosted" ? "DexScreener + Jupiter" : "Jupiter" })}</p>
          <div className="flex items-center gap-2">
            <Select value={opts.pageSize} onChange={(e) => setOpts({ pageSize: Number(e.target.value) })} className="h-8 w-32 text-xs" aria-label={t("perPage")}>
              {[25, 50, 100].map((n) => <option key={n} value={n}>{t("perPageN", { n: formatNumber(n, locale) })}</option>)}
            </Select>
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label={tc("previous")}><ChevronLeft className="rtl:rotate-180" /></Button>
            <span className="tabular">{formatNumber(page, locale)} / {formatNumber(pages, locale)}</span>
            <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label={tc("next")}><ChevronRight className="rtl:rotate-180" /></Button>
          </div>
        </div>
      )}
    </div>
  );
}
