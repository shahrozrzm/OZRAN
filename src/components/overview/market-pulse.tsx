"use client";
import { useLocale, useTranslations } from "next-intl";
import { useUsd } from "@/lib/client/use-usd";
import { motion } from "motion/react";
import { Activity, Gauge } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { ChangePill, Skeleton } from "@/components/ui/misc";
import { AnimatedNumber, LiveDot, PulseGauge, Ticker } from "@/components/ui/live";
import { TokenIcon } from "@/components/market/token-icon";
import { useApi } from "@/lib/client/use-fetch";
import { formatNumber } from "@/lib/utils";
import { pulseIndex } from "@/lib/market/pulse";
import type { MarketToken } from "@/lib/market/types";

type Summary = { count: number; gainers: number; losers: number; medianChange24h: number | null; totalVolume24h: number | null };
type ListRes = { items: MarketToken[]; summary?: Summary; degraded?: boolean };
type Net = { slot: number; tps: number | null; epoch: number; epochProgress: number };

/** Overview hero: the OZRAN Market Pulse (breadth of the top 100 tokens), live Solana network numbers. */
export function MarketPulse() {
  const t = useTranslations("pulse");
  const locale = useLocale();
  const usd = useUsd();
  const top = useApi<ListRes>("/api/market/tokens?category=top&pageSize=5", { refreshMs: 60_000 });
  const net = useApi<Net>("/api/platform/network", { refreshMs: 15_000 });
  const s = top.data?.summary;
  const p = s ? pulseIndex(s) : null;
  return (
    <Card className="lp-hero overflow-hidden" data-testid="market-pulse">
      <CardContent className="grid gap-6 pt-6 md:grid-cols-[auto_1fr] md:items-center">
        <div className="grid place-items-center">
          {p ? <PulseGauge value={p.index} label={t(`zone.${p.zone}`)} sub={t("gaugeSub")} /> : top.error ? <p role="alert" className="max-w-56 text-center text-sm text-fg-muted">{top.error.message}</p> : <Skeleton className="h-[192px] w-[220px]" />}
        </div>
        <div className="grid gap-4">
          <div>
            <p className="flex items-center gap-2 text-xs font-medium text-accent"><Gauge className="size-4" />{t("title")}</p>
            <p className="mt-1 text-sm leading-relaxed text-fg-muted">{t("explain", { count: formatNumber(s?.count ?? 100, locale) })}</p>
          </div>
          {!s && !top.error && <Skeleton className="h-8" />}
          {s && p && (
            <div className="grid gap-1.5">
              <div className="flex justify-between text-xs"><span className="text-positive">{t("gainers", { n: formatNumber(s.gainers, locale) })}</span><span className="text-negative">{t("losers", { n: formatNumber(s.losers, locale) })}</span></div>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-3" dir="ltr">
                <motion.div className="h-full bg-positive" initial={{ width: 0 }} animate={{ width: `${p.breadth * 100}%` }} transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }} />
                <motion.div className="h-full bg-negative" initial={{ width: 0 }} animate={{ width: `${(1 - p.breadth) * 100}%` }} transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }} />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label={t("median")} value={s?.medianChange24h != null ? <ChangePill value={s.medianChange24h} locale={locale} /> : "—"} />
            <Tile label={t("volume")} value={s?.totalVolume24h != null ? <AnimatedNumber value={s.totalVolume24h} format={(v) => usd(v, { compact: true })} /> : "—"} />
            <Tile label={<><LiveDot className="me-1" />{t("tps")}</>} value={net.data?.tps != null ? <AnimatedNumber value={net.data.tps} format={(v) => formatNumber(Math.round(v), locale)} /> : "—"} />
            <Tile label={t("slot")} value={net.data ? <AnimatedNumber value={net.data.slot} format={(v) => formatNumber(Math.round(v), locale)} /> : "—"} />
          </div>
          <p className="text-[11px] text-fg-subtle">{t("note")}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function Tile({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface-2/85 p-3 backdrop-blur">
      <p className="flex items-center text-[11px] text-fg-muted">{label}</p>
      <p className="mt-1 truncate font-semibold tabular" dir="ltr">{value}</p>
    </div>
  );
}

/** Live ticker of the movers in a category (default: trending), linking to each token. */
export function MoversTicker({ category = "trending" }: { category?: string }) {
  const t = useTranslations("pulse");
  const locale = useLocale();
  const usd = useUsd();
  const { data, loading } = useApi<ListRes>(`/api/market/tokens?category=${category}&interval=1h&pageSize=20`, { refreshMs: 60_000 });
  const items = (data?.items ?? []).filter((x) => x.change24h != null).slice(0, 20);
  if (!items.length) return loading && !data ? <Skeleton className="h-11 rounded-2xl" /> : null; // the ticker's own height
  return (
    <div className="flex min-w-0 items-center gap-3 overflow-hidden rounded-2xl border border-border bg-surface/60 py-2 ps-3 backdrop-blur" data-testid="movers-ticker">
      <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-fg-muted"><Activity className="size-4 text-accent" />{t("movers")}</span>
      <Ticker label={t("movers")} className="flex-1" seconds={Math.max(30, items.length * 3)}>
        {items.map((x) => (
          <Link key={x.id} href={`/app/market/${x.id}`} className="flex shrink-0 items-center gap-2 rounded-full border border-border bg-surface-2/70 px-3 py-1 text-xs hover:border-border-strong">
            <TokenIcon src={x.icon} symbol={x.symbol} size={16} />
            <span className="font-medium">{x.symbol}</span>
            <span className="tabular text-fg-muted" dir="ltr">{usd(x.priceUsd)}</span>
            <ChangePill value={x.change24h} locale={locale} />
          </Link>
        ))}
      </Ticker>
    </div>
  );
}
