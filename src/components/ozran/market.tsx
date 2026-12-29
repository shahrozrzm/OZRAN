"use client";
import dynamic from "next/dynamic";
import { partMissing } from "@/components/ui/part-missing";
import { useLocale, useTranslations } from "next-intl";
import { useUsd } from "@/lib/client/use-usd";
import { CandlestickChart, Droplets } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { ChangePill, EmptyState, ErrorState, Skeleton, Stat } from "@/components/ui/misc";
import { formatNumber, safeHref, shortAddress, timeAgo } from "@/lib/utils";
import { solscanUrl } from "@/lib/solana/constants";
import type { MarketPair, MarketToken, Timeframe } from "@/lib/market/types";

// The chart library is large: it loads only when there is something to draw.
const PriceChart = dynamic(() => import("@/components/market/price-chart").then((m) => m.PriceChart).catch(partMissing), { ssr: false, loading: () => <Skeleton className="h-[28rem]" /> });

export type HubMarket = { token: MarketToken; pairs: MarketPair[]; pairsAvailable: boolean; timeframes: Timeframe[] };
type Feed = { data: HubMarket | null; error: Error | null; loading: boolean; refresh: () => void };

const STATS = ["price", "marketCap", "fdv", "liquidity", "volume", "holders", "circulating", "totalSupply"] as const;

/** Before launch every figure says so in words: a zero or a dash could be read as a real value. */
export function HubStats({ mint, feed }: { mint: string | null; feed: Feed }) {
  const t = useTranslations("ozrn");
  const locale = useLocale();
  const usd = useUsd();
  const k = feed.data?.token;
  const money = (v: number | null | undefined, compact = true) => (v == null ? null : usd(v, { compact }));
  const values: Record<(typeof STATS)[number], string | null> = {
    price: money(k?.priceUsd, false), marketCap: money(k?.marketCap), fdv: money(k?.fdv), liquidity: money(k?.liquidity), volume: money(k?.volume24h),
    holders: k?.holders == null ? null : formatNumber(k.holders, locale), circulating: k?.circulatingSupply == null ? null : formatNumber(k.circulatingSupply, locale, { compact: true }),
    totalSupply: k?.totalSupply == null ? null : formatNumber(k.totalSupply, locale, { compact: true }),
  };
  return (
    <Card data-testid="hub-stats">
      <CardContent>
        <div className="grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-4">
          {STATS.map((s) => (
            <Stat key={s} label={t(`stats.${s}`)} value={
              !mint ? <span className="font-sans text-sm font-medium text-fg-muted">{t("notLaunched")}</span>
              : values[s] ? <span dir="ltr">{values[s]}</span>
              : feed.loading ? <Skeleton className="h-6 w-20" />
              : <span className="font-sans text-sm font-medium text-fg-muted">{t("notAvailable")}</span>
            } sub={mint && s === "price" && k ? <ChangePill value={k.change24h} locale={locale} /> : undefined} />
          ))}
        </div>
        <p className="mt-5 border-t border-border pt-3 text-xs text-fg-subtle">{mint ? t("dataSource") : t("statsPre")}</p>
      </CardContent>
    </Card>
  );
}

export function HubChart({ mint, feed }: { mint: string | null; feed: Feed }) {
  const t = useTranslations("ozrn");
  if (!mint) {
    return (
      <Card className="hub-chart-empty relative grid min-h-[22rem] place-items-center overflow-hidden p-6 text-center lg:min-h-full" data-testid="hub-chart-pre">
        <div className="relative max-w-sm">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl border border-border bg-surface-2 text-accent"><CandlestickChart className="size-6" aria-hidden /></span>
          <h3 className="mt-5 font-display text-lg font-semibold">{t("chartPreTitle")}</h3>
          <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t("chartPre")}</p>
        </div>
      </Card>
    );
  }
  return (
    <Card data-testid="hub-chart"><CardContent>
      {feed.data ? <PriceChart assetId={mint} timeframes={feed.data.timeframes} height={420} /> : feed.error ? <ErrorState message={feed.error.message} onRetry={feed.refresh} /> : <Skeleton className="h-[28rem]" />}
    </CardContent></Card>
  );
}

export function HubLiquidity({ mint, feed, onCurve }: { mint: string | null; feed: Feed; /** Still sold on the pump.fun curve, so there is no pool yet. */ onCurve: boolean }) {
  const t = useTranslations("ozrn");
  const locale = useLocale();
  const usd = useUsd();
  if (!mint) return <EmptyState icon={<Droplets className="size-5" />} title={t("poolsPreTitle")} description={t("poolsPre")} />;
  // The market service lists the curve as a "pair" without liquidity: that is not a pool.
  if (onCurve) return <EmptyState icon={<Droplets className="size-5" />} title={t("poolsPreTitle")} description={t("pump.noPool")} />;
  if (feed.error && !feed.data) return <ErrorState message={feed.error.message} onRetry={feed.refresh} />;
  if (!feed.data) return <Skeleton className="h-40" />;
  const pools = feed.data.pairs.filter((p) => p.dex !== "pumpfun");
  if (!feed.data.pairsAvailable || !pools.length) return <EmptyState icon={<Droplets className="size-5" />} title={feed.data.pairsAvailable ? t("noPools") : t("notAvailable")} />;
  return (
    <div>
      <ul className="grid gap-3">
        {pools.slice(0, 5).map((p) => (
          <li key={p.pairAddress} className="card grid grid-cols-2 gap-4 p-4 sm:grid-cols-5 sm:items-center">
            <div className="col-span-2 sm:col-span-1"><a href={safeHref(p.url) ?? undefined} target="_blank" rel="noopener noreferrer" className="font-medium capitalize hover:text-accent">{p.dex}</a><p className="text-xs text-fg-muted" dir="ltr">{p.baseSymbol}/{p.quoteSymbol}</p></div>
            <Stat label={t("stats.liquidity")} value={usd(p.liquidityUsd, { compact: true })} />
            <Stat label={t("stats.volume")} value={usd(p.volume24h, { compact: true })} />
            <Stat label={t("poolCreated")} value={<span className="text-sm">{p.createdAt ? timeAgo(p.createdAt, locale) : t("notAvailable")}</span>} />
            <a href={solscanUrl("address", p.pairAddress, "mainnet")} target="_blank" rel="noopener noreferrer" className="font-mono text-xs text-accent hover:underline" dir="ltr">{shortAddress(p.pairAddress, 6, 6)}</a>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-fg-subtle">{t("lockNote")}</p>
    </div>
  );
}
