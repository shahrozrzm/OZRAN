"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BarChart3 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Address, ErrorState, Skeleton, Stat } from "@/components/ui/misc";
import { BarSeries, MultiLine } from "@/components/charts/simple-charts";
import { useApi } from "@/lib/client/use-fetch";
import { cn, formatNumber } from "@/lib/utils";
import type { Candle, Summary } from "@/lib/launchpad/curve-analytics";
import { fmtPrice } from "./shared";

type AnalyticsRes = {
  window: string; summary: Summary; windows: Record<"1h" | "24h" | "7d", Summary>; candles: Candle[];
  estimated: { topBuyersPct: number | null; firstBlockBuyers: number | null }; tradesIndexed: number; truncated: boolean; indexedAt: string;
  holders: { supply: string; holders: { account: string; owner: string | null; amount: string; percent: number; ownerIsProgram: boolean }[] } | null;
};
const WINDOWS = ["1h", "24h", "7d", "all"] as const;

/** Launch analytics from indexed on-chain trades. Estimates are labelled; holders come from the chain. */
export function CurveAnalytics({ address, network, special }: { address: string; network: string; special: Record<string, string> }) {
  const t = useTranslations("curves.analytics");
  const locale = useLocale();
  const [w, setW] = useState<(typeof WINDOWS)[number]>("24h");
  const { data, error, loading, refresh } = useApi<AnalyticsRes>(`/api/launchpad/curves/${address}/analytics?network=${network}&window=${w}`, { refreshMs: 30_000 });
  const fmtTime = (ts: number) => new Date(ts * 1000).toLocaleString(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const s = data?.summary;
  return (
    <Card data-testid="curve-analytics">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2 text-base"><BarChart3 className="size-4" /> {t("title")}</CardTitle>
          <CardDescription>{t("source")}</CardDescription>
        </div>
        <div className="flex gap-1" role="tablist" aria-label={t("window")}>
          {WINDOWS.map((k) => (
            <button key={k} role="tab" aria-selected={w === k} onClick={() => setW(k)}
              className={cn("rounded-md px-2 py-1 text-xs", w === k ? "bg-accent/10 text-accent" : "text-fg-muted hover:text-fg")}>{k === "all" ? t("all") : k}</button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="grid gap-5">
        {error ? <ErrorState message={error.message} onRetry={refresh} /> : loading && !data ? <Skeleton className="h-48" /> : !s ? null : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label={t("volume")} value={`${formatNumber(s.volumeSol, locale, { maxFrac: 3 })} SOL`} />
              <Stat label={t("trades")} value={`${s.trades}`} sub={t("buysSells", { buys: s.buys, sells: s.sells })} />
              <Stat label={t("traders")} value={`${s.traders}`} sub={t("buyersSellers", { buyers: s.buyers, sellers: s.sellers })} />
              <Stat label={t("netFlow")} value={`${formatNumber(s.netFlowSol, locale, { maxFrac: 3 })} SOL`} sub={s.priceChangePct == null ? "—" : `${formatNumber(s.priceChangePct, locale, { maxFrac: 2 })}%`} />
            </div>
            {data.candles.length > 1 ? (
              <div className="grid gap-5 lg:grid-cols-2">
                <div>
                  <p className="mb-2 text-xs text-fg-muted">{t("price")}</p>
                  <MultiLine series={[{ label: t("closePrice"), values: data.candles.map((c) => c.c) }]} height={180} format={(v) => `${fmtPrice(v)}`} xLabel={(i) => fmtTime(data.candles[i]?.t ?? 0)} />
                </div>
                <div>
                  <p className="mb-2 text-xs text-fg-muted">{t("volumeChart")}</p>
                  <BarSeries data={data.candles.map((c) => ({ label: fmtTime(c.t), value: c.v }))} height={180} format={(v) => `${formatNumber(v, locale, { maxFrac: 4 })} SOL`} />
                </div>
              </div>
            ) : <p className="text-sm text-fg-muted">{t("notEnough")}</p>}
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat label={<span className="flex items-center gap-1">{t("topBuyers")} <Badge tone="warning">{t("estimate")}</Badge></span>} value={data.estimated.topBuyersPct == null ? "—" : `${formatNumber(data.estimated.topBuyersPct, locale, { maxFrac: 1 })}%`} sub={t("topBuyersNote")} />
              <Stat label={<span className="flex items-center gap-1">{t("firstBlock")} <Badge tone="warning">{t("monitoring")}</Badge></span>} value={data.estimated.firstBlockBuyers == null ? "—" : `${data.estimated.firstBlockBuyers}`} sub={t("firstBlockNote")} />
              <Stat label={t("fees")} value={`${formatNumber(s.feesSol, locale, { maxFrac: 4 })} SOL`} sub={t("indexed", { n: data.tradesIndexed })} />
            </div>
            {data.holders && (
              <div>
                <p className="mb-2 text-sm font-medium">{t("holders")}</p>
                <p className="mb-2 text-xs text-fg-subtle">{t("holdersNote")}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs" data-testid="curve-holders">
                    <thead><tr className="text-start text-fg-subtle"><th className="py-1 text-start">#</th><th className="text-start">{t("owner")}</th><th className="text-end">%</th><th className="text-end">{t("kind")}</th></tr></thead>
                    <tbody>
                      {data.holders.holders.slice(0, 10).map((h, i) => (
                        <tr key={h.account} className="border-t border-border">
                          <td className="py-1.5">{i + 1}</td>
                          <td>{h.owner ? <Address value={h.owner} /> : "—"}</td>
                          <td className="text-end tabular">{formatNumber(h.percent, locale, { maxFrac: 2 })}%</td>
                          <td className="text-end text-fg-muted">{h.owner && special[h.owner] ? special[h.owner] : h.ownerIsProgram ? t("program") : t("wallet")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
