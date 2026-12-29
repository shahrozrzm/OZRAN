"use client";
import { useState } from "react";
import { useUsd } from "@/lib/client/use-usd";
import { useLocale, useTranslations } from "next-intl";
import { Activity, BarChart3 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton, Stat, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { AllocationDonut, BarSeries } from "@/components/charts/simple-charts";
import { useAuth } from "@/components/providers/auth-provider";
import { Link } from "@/i18n/navigation";
import { useApi } from "@/lib/client/use-fetch";
import { formatNumber, formatPct, shortAddress } from "@/lib/utils";
import type { MarketToken } from "@/lib/market/types";
import { AnimatedNumber } from "@/components/ui/live";

type Me = { days: number; series: { day: string; count: number; usd: number }[]; trades: number; usdVolume: number; tokensCreated: number; transactions: { kind: string; status: string; count: number }[]; topTokens: { mint: string; symbol: string | null; count: number }[] };

export function AnalyticsView() {
  const t = useTranslations("analytics");
  const { user } = useAuth();
  return (
    <Tabs defaultValue="market">
      <TabsList className="mb-5"><TabsTrigger value="market">{t("market")}</TabsTrigger><TabsTrigger value="me">{t("mine")}</TabsTrigger></TabsList>
      <TabsContent value="market"><MarketAnalytics /></TabsContent>
      <TabsContent value="me">{user ? <MyAnalytics /> : <EmptyState icon={<Activity className="size-5" />} title={t("signIn")} description={t("signInDesc")} />}</TabsContent>
    </Tabs>
  );
}

/** Derived only from the live provider snapshot of top Solana tokens. Nothing is stored or extrapolated. */
function MarketAnalytics() {
  const t = useTranslations("analytics");
  const tc = useTranslations("common");
  const locale = useLocale();
  const usd = useUsd();
  const { data, error, refresh } = useApi<{ items: MarketToken[]; degraded?: boolean }>("/api/market/tokens?category=top&pageSize=100", { refreshMs: 120_000 });
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-96" />;
  const items = data.items.filter((x) => x.marketCap != null);
  if (!items.length) return <EmptyState icon={<BarChart3 className="size-5" />} title={t("noData")} />;
  const sorted = [...items].sort((a, b) => b.marketCap! - a.marketCap!);
  const mcap = [...sorted.slice(0, 7).map((x) => ({ label: x.symbol, value: x.marketCap! })), { label: tc("other"), value: sorted.slice(7).reduce((s, x) => s + x.marketCap!, 0) }].filter((x) => x.value > 0);
  const withChange = items.filter((x) => x.change24h != null);
  const n = (v: number) => formatNumber(v, locale);
  const BINS = [[-Infinity, -20], [-20, -10], [-10, -5], [-5, 0], [0, 5], [5, 10], [10, 20], [20, Infinity]] as const;
  const hist = BINS.map(([lo, hi]) => ({ label: lo === -Infinity ? `< ${n(hi)}%` : hi === Infinity ? `> ${n(lo)}%` : `${n(lo)}…${n(hi)}%`, value: withChange.filter((x) => x.change24h! >= lo && x.change24h! < hi).length }));
  const up = withChange.filter((x) => x.change24h! > 0).length;
  const totalVol = items.reduce((s, x) => s + (x.volume24h ?? 0), 0);
  const totalMcap = items.reduce((s, x) => s + x.marketCap!, 0);
  const movers = [...withChange].sort((a, b) => b.change24h! - a.change24h!);
  const turnover = items.filter((x) => x.volume24h && x.marketCap && x.marketCap > 1e6).map((x) => ({ ...x, r: x.volume24h! / x.marketCap! })).sort((a, b) => b.r - a.r).slice(0, 8);
  const row = (x: MarketToken, v: React.ReactNode) => (
    <Link key={x.id} href={`/app/market/${x.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-accent"><span className="flex min-w-0 items-baseline gap-2"><bdi className="max-w-[60%] shrink-0 truncate">{x.symbol}</bdi><bdi className="min-w-0 truncate text-xs text-fg-subtle">{x.name}</bdi></span><span className="tabular shrink-0">{v}</span></Link>
  );
  return (
    <div className="grid grid-cols-1 gap-5">
      {data.degraded && <Notice tone="warning">{t("degraded")}</Notice>}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Card className="p-4 sm:p-5"><Stat label={t("trackedTokens")} value={<AnimatedNumber value={items.length} from={0} format={(v) => formatNumber(Math.round(v), locale)} />} sub={t("topSnapshot")} /></Card>
        <Card className="p-4 sm:p-5"><Stat label={t("combinedMcap")} value={<AnimatedNumber value={totalMcap} from={0} format={(v) => usd(v, { compact: true })} />} /></Card>
        <Card className="p-4 sm:p-5"><Stat label={t("combinedVolume")} value={<AnimatedNumber value={totalVol} from={0} format={(v) => usd(v, { compact: true })} />} /></Card>
        <Card className="p-4 sm:p-5"><Stat label={t("breadth")} value={<bdi dir="ltr">{formatNumber(up, locale)} / {formatNumber(withChange.length, locale)}</bdi>} sub={t("breadthSub")} /></Card>
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>{t("mcapShare")}</CardTitle></CardHeader><CardContent><AllocationDonut data={mcap} /></CardContent></Card>
        <Card><CardHeader><div><CardTitle>{t("changeDist")}</CardTitle><p className="mt-1 text-xs text-fg-subtle">{t("changeDistSub")}</p></div></CardHeader><CardContent><BarSeries data={hist} height={200} /></CardContent></Card>
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card><CardHeader><CardTitle>{t("gainers")}</CardTitle></CardHeader><CardContent className="divide-y divide-border/60">{movers.slice(0, 8).map((x) => row(x, <span className="text-positive">{formatPct(x.change24h, locale)}</span>))}</CardContent></Card>
        <Card><CardHeader><CardTitle>{t("losers")}</CardTitle></CardHeader><CardContent className="divide-y divide-border/60">{movers.slice(-8).reverse().map((x) => row(x, <span className="text-negative">{formatPct(x.change24h, locale)}</span>))}</CardContent></Card>
        <Card><CardHeader><div><CardTitle>{t("turnover")}</CardTitle><p className="mt-1 text-xs text-fg-subtle">{t("turnoverSub")}</p></div></CardHeader><CardContent className="divide-y divide-border/60">{turnover.map((x) => row(x, `${formatNumber(x.r * 100, locale, { maxFrac: 1 })}%`))}</CardContent></Card>
      </div>
      <p className="text-[11px] text-fg-subtle">{t("marketNote")}</p>
    </div>
  );
}

function MyAnalytics() {
  const t = useTranslations("analytics");
  const locale = useLocale();
  const usd = useUsd();
  const [days, setDays] = useState("30");
  const { data, error, refresh } = useApi<Me>(`/api/analytics/me?days=${days}`);
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-96" />;
  const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  const confirmed = data.transactions.filter((x) => x.status === "CONFIRMED").reduce((s, x) => s + x.count, 0);
  const all = data.transactions.reduce((s, x) => s + x.count, 0);
  const byKind = Object.entries(data.transactions.reduce<Record<string, number>>((a, x) => ({ ...a, [x.kind]: (a[x.kind] ?? 0) + x.count }), {})).map(([label, value]) => ({ label, value }));
  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="flex justify-end"><Select aria-label={t("range")} className="w-36" value={days} onChange={(e) => setDays(e.target.value)}>{["7", "30", "90", "365"].map((d) => <option key={d} value={d}>{t("days", { n: d })}</option>)}</Select></div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Card className="p-4 sm:p-5"><Stat label={t("swaps")} value={<AnimatedNumber value={data.trades} from={0} format={(v) => formatNumber(Math.round(v), locale)} />} /></Card>
        <Card className="p-4 sm:p-5"><Stat label={t("swapVolume")} value={<AnimatedNumber value={data.usdVolume} from={0} format={(v) => usd(v, { compact: true })} />} sub={t("atRecord")} /></Card>
        <Card className="p-4 sm:p-5"><Stat label={t("tokensCreated")} value={<AnimatedNumber value={data.tokensCreated} from={0} format={(v) => formatNumber(Math.round(v), locale)} />} /></Card>
        <Card className="p-4 sm:p-5"><Stat label={t("successRate")} value={all ? `${formatNumber((confirmed / all) * 100, locale, { maxFrac: 1 })}%` : "—"} sub={t("ofTx", { n: all })} /></Card>
      </div>
      {!data.trades && !all ? <EmptyState icon={<Activity className="size-5" />} title={t("noActivity")} description={t("noActivityDesc")} /> : (
        <>
          <Card><CardHeader><CardTitle>{t("swapsPerDay")}</CardTitle></CardHeader><CardContent><BarSeries data={data.series.map((s) => ({ label: label(s.day), value: s.count }))} height={180} /></CardContent></Card>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card><CardHeader><CardTitle>{t("txByKind")}</CardTitle></CardHeader><CardContent>{byKind.length ? <AllocationDonut data={byKind} format="number" /> : <p className="text-sm text-fg-muted">—</p>}</CardContent></Card>
            <Card><CardHeader><CardTitle>{t("topTokens")}</CardTitle></CardHeader><CardContent className="divide-y divide-border/60">{data.topTokens.length ? data.topTokens.map((x) => <div key={x.mint} className="flex justify-between py-2 text-sm"><span>{x.symbol ?? shortAddress(x.mint)}</span><span className="tabular text-fg-muted">{t("timesTraded", { n: x.count })}</span></div>) : <p className="text-sm text-fg-muted">—</p>}</CardContent></Card>
          </div>
        </>
      )}
      <p className="text-[11px] text-fg-subtle">{t("mineNote")}</p>
    </div>
  );
}
