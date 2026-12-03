"use client";
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Search, ChevronLeft, ChevronRight, Star } from "lucide-react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Switch, Tabs, TabsList, TabsTrigger } from "@/components/ui/misc";
import { MarketTable, type SortState } from "./market-table";
import { useApi } from "@/lib/client/use-fetch";
import { useFavorites } from "@/lib/client/use-favorites";
import { useAuth } from "@/components/providers/auth-provider";
import { api } from "@/lib/client/api";
import type { MarketToken } from "@/lib/market/types";

const CATEGORIES = ["top", "trending", "majors", "new", "verified", "organic", "boosted", "favorites"] as const;
type Res = { items: MarketToken[]; total: number; page: number; pageSize: number; degraded: boolean; fetchedAt: string };

function FavoritesView({ favorites, toggle }: { favorites: Set<string>; toggle: (id: string) => void }) {
  const t = useTranslations("market");
  const { user } = useAuth();
  const [items, setItems] = useState<MarketToken[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ids = useMemo(() => [...favorites], [favorites]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears favorites results when the list empties; the fetch branch sets state asynchronously
    if (!ids.length) return setItems([]);
    let off = false;
    Promise.all(ids.map((id) => api<{ token: MarketToken }>(`/api/market/token/${encodeURIComponent(id)}`).then((d) => d.token).catch(() => null)))
      .then((r) => !off && setItems(r.filter(Boolean) as MarketToken[]))
      .catch((e) => !off && setErr((e as Error).message));
    return () => { off = true; };
  }, [ids]);
  if (!user || !ids.length) return <EmptyState icon={<Star className="size-5" />} title={t("emptyFavorites")} description={t("emptyFavoritesDesc")} className="m-5" />;
  if (err) return <ErrorState className="m-5" message={err} />;
  return <MarketTable items={items} loading={!items} favorites={favorites} onToggleFavorite={toggle} rows={ids.length} />;
}

export function MarketExplorer() {
  const t = useTranslations("market");
  const tc = useTranslations("common");
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const category = (CATEGORIES as readonly string[]).includes(params.get("category") ?? "") ? params.get("category")! : "top";
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [interval, setInterval_] = useState("24h");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [minLiq, setMinLiq] = useState("0");
  const [sort, setSort] = useState<SortState>(null);
  const [page, setPage] = useState(1);
  const { favorites, toggle } = useFavorites();

  useEffect(() => { const id = setTimeout(() => setDebounced(q), 250); return () => clearTimeout(id); }, [q]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- pagination resets whenever filters change
  useEffect(() => setPage(1), [category, debounced, interval, verifiedOnly, minLiq, sort]);

  const qs = new URLSearchParams({ category, interval, page: String(page), pageSize: "25" });
  if (debounced) qs.set("q", debounced);
  if (verifiedOnly) qs.set("verified", "true");
  if (minLiq !== "0") qs.set("minLiquidity", minLiq);
  if (sort) { qs.set("sort", sort.key); qs.set("dir", sort.dir); }
  const { data, error, loading, refresh } = useApi<Res>(category === "favorites" ? null : `/api/market/tokens?${qs}`, { refreshMs: 60_000 });

  const setCategory = (c: string) => router.replace(`${pathname}?category=${c}`);
  const onSort = (key: string) => setSort((s) => (s?.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const supportsInterval = ["top", "trending", "organic"].includes(category);

  return (
    <div className="space-y-4">
      <Tabs value={category} onValueChange={setCategory}>
        <TabsList>{CATEGORIES.map((c) => <TabsTrigger key={c} value={c}>{t(`categories.${c}`)}</TabsTrigger>)}</TabsList>
      </Tabs>

      {category !== "favorites" && (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("filterPlaceholder")} className="ps-9" aria-label={t("filterPlaceholder")} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {supportsInterval && (
              <Select value={interval} onChange={(e) => setInterval_(e.target.value)} className="w-28" aria-label={t("interval")}>
                {["5m", "1h", "6h", "24h"].map((i) => <option key={i} value={i}>{i}</option>)}
              </Select>
            )}
            <Select value={minLiq} onChange={(e) => setMinLiq(e.target.value)} className="w-40" aria-label={t("minLiquidity")}>
              <option value="0">{t("minLiquidity")}: —</option>
              {["10000", "100000", "1000000"].map((v) => <option key={v} value={v}>≥ ${Number(v).toLocaleString()}</option>)}
            </Select>
            <label className="flex items-center gap-2 text-sm text-fg-muted"><Switch checked={verifiedOnly} onCheckedChange={setVerifiedOnly} />{t("verifiedOnly")}</label>
          </div>
        </div>
      )}

      {data?.degraded && <Notice tone="warning">{t("degraded")}</Notice>}

      <Card className="overflow-hidden">
        {category === "favorites" ? <FavoritesView favorites={favorites} toggle={toggle} /> :
          error ? <ErrorState className="m-5" message={error.message} onRetry={refresh} /> :
          data && data.items.length === 0 ? <EmptyState className="m-5" title={t("empty")} /> :
          <MarketTable items={data?.items ?? null} loading={loading} favorites={favorites} onToggleFavorite={toggle} sort={sort} onSort={onSort} rows={12} />}
      </Card>

      {category !== "favorites" && data && data.total > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 text-sm text-fg-muted sm:flex-row">
          <p>{t("showing", { from: (data.page - 1) * data.pageSize + 1, to: Math.min(data.page * data.pageSize, data.total), total: data.total })} · {t("source", { source: category === "majors" ? "CoinGecko" : category === "boosted" ? "DexScreener + Jupiter" : "Jupiter" })}</p>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label={tc("previous")}><ChevronLeft className="rtl:rotate-180" /></Button>
            <span className="tabular">{page} / {pages}</span>
            <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} aria-label={tc("next")}><ChevronRight className="rtl:rotate-180" /></Button>
          </div>
        </div>
      )}
    </div>
  );
}
