"use client";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { createChart, CandlestickSeries, HistogramSeries, AreaSeries, LineSeries, createSeriesMarkers, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { cn } from "@/lib/utils";
import type { Candle, ChartSeries, Timeframe } from "@/lib/market/types";
import { CHART_MODES, type ChartMode } from "@/lib/chart-prefs";
import { usePrefsOptional } from "@/components/providers/preferences-provider";
import { placeMarks, sma, type TradeMark } from "@/lib/market/chart-tools";
import { gtDirect, gtDirectPool } from "@/lib/client/gt-direct";
import { gtOhlcvUrl, parseGtOhlcv } from "@/lib/market/gt-ohlcv";

import { cssVar, useThemeKey, withAlpha } from "@/lib/client/theme-colors";

const AVERAGES = [{ period: 20, color: "--signal" }, { period: 50, color: "--warning" }] as const;

/** `marks`: the signed-in user's own recorded trades of this token, drawn as arrows. */
export function PriceChart({ assetId, timeframes, height = 380, marks }: { assetId: string; timeframes: Timeframe[]; height?: number; marks?: TradeMark[] }) {
  const [averages, setAverages] = useState(false);
  const t = useTranslations("market.chart");
  const locale = useLocale();
  const tc = useTranslations("common");
  const { chartTimeframe, chartMode } = usePrefsOptional();
  // The saved default applies until the visitor picks something on this chart.
  const [pickedTf, setTf] = useState<Timeframe | null>(null);
  const [pickedMode, setMode] = useState<ChartMode | null>(null);
  const wanted = pickedTf ?? chartTimeframe;
  const tf = timeframes.includes(wanted) ? wanted : timeframes.includes("1h") ? "1h" : timeframes[0];
  const mode = pickedMode ?? chartMode;
  const { data: read, error, loading, refresh } = useApi<ChartSeries>(timeframes.length ? `/api/market/chart/${encodeURIComponent(assetId)}?tf=${tf}` : null, { refreshMs: 60_000 });
  // The candles before stay while the next interval loads; when it fails they would stand under the wrong interval.
  const data = error && read?.timeframe !== tf ? null : read;
  // The free chart provider rate-limits shared server IPs. With nothing to show yet, retry quietly a few times
  // (10s, 20s, 40s) before saying it failed; once a chart is on screen a failed refresh just keeps it.
  const [attempt, setAttempt] = useState({ key: "", n: 0 });
  const key = `${assetId}:${tf}`;
  const tries = attempt.key === key ? attempt.n : 0;
  const retrying = !!error && !data && tries < 3;
  useEffect(() => {
    if (!retrying) return;
    const id = setTimeout(() => { setAttempt({ key, n: tries + 1 }); refresh(); }, 10_000 * 2 ** tries);
    return () => clearTimeout(id);
  }, [retrying, tries, key, refresh]);
  // When the server is rate-limited by the free provider, it hands back the pool and the browser asks the same public
  // API itself (from the visitor's own connection). Same data, same provider; refreshed with each server poll.
  const directKey = data?.clientFetch ? `${data.pool ?? assetId}:${data.timeframe}` : null;
  const [direct, setDirect] = useState<{ key: string; candles?: Candle[]; error?: string } | null>(null);
  useEffect(() => {
    if (!data?.clientFetch || !directKey) return;
    const ctl = new AbortController();
    const { timeframe } = data;
    gtDirectPool(assetId, data.pool, ctl.signal)
      .then((pool) => (pool ? gtDirect(gtOhlcvUrl(pool, timeframe, assetId), (j) => parseGtOhlcv(j, timeframe), ctl.signal) : []))
      .then((candles) => setDirect({ key: directKey, candles }))
      .catch((e: Error) => { if (e.name !== "AbortError") setDirect((d) => ({ key: directKey, candles: d?.key === directKey ? d.candles : undefined, error: e.message })); });
    return () => ctl.abort();
  }, [data, directKey, assetId]);
  const directNow = directKey && direct?.key === directKey ? direct : null;
  const candles: Candle[] | undefined = directKey ? directNow?.candles : data?.candles;
  const directWaiting = !!directKey && !directNow;
  const directFailed = !!directKey && !!directNow?.error && !directNow.candles;
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const themeKey = useThemeKey();

  useEffect(() => {
    if (!el.current || !candles?.length) return;
    const c = createChart(el.current, {
      height,
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: cssVar("--fg-muted"), fontFamily: cssVar("--type-mono") || "monospace", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: cssVar("--grid-line") }, horzLines: { color: cssVar("--grid-line") } },
      rightPriceScale: { borderColor: cssVar("--border") },
      timeScale: { borderColor: cssVar("--border"), timeVisible: !["1d", "1w", "1M"].includes(tf) },
      crosshair: { mode: 1 },
      localization: { priceFormatter: (p: number) => (p < 0.01 ? p.toPrecision(4) : p.toLocaleString(locale, { maximumFractionDigits: p < 1 ? 6 : 2 })) },
    });
    const pos = cssVar("--positive");
    const neg = cssVar("--negative");
    const bars = candles.map((k) => ({ ...k, time: k.time as UTCTimestamp }));
    let main: ISeriesApi<"Candlestick"> | ISeriesApi<"Line"> | ISeriesApi<"Area">;
    if (mode === "candles") {
      main = c.addSeries(CandlestickSeries, { upColor: pos, downColor: neg, borderVisible: false, wickUpColor: pos, wickDownColor: neg });
      main.setData(bars);
    } else if (mode === "line") {
      main = c.addSeries(LineSeries, { color: cssVar("--accent"), lineWidth: 2 });
      main.setData(bars.map((k) => ({ time: k.time, value: k.close })));
    } else {
      const accent = cssVar("--accent");
      main = c.addSeries(AreaSeries, { lineColor: accent, topColor: withAlpha(accent, 0.25), bottomColor: withAlpha(accent, 0), lineWidth: 2 });
      main.setData(bars.map((k) => ({ time: k.time, value: k.close })));
    }
    if (bars.some((k) => k.volume)) {
      const vol = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      vol.setData(bars.map((k) => ({ time: k.time, value: k.volume ?? 0, color: withAlpha(k.close >= k.open ? pos : neg, 0.33) })));
    }
    if (averages) for (const a of AVERAGES) {
      c.addSeries(LineSeries, { color: cssVar(a.color), lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
        .setData(sma(candles, a.period).map((x) => ({ time: x.time as UTCTimestamp, value: x.value })));
    }
    const placed = marks?.length ? placeMarks(candles, marks) : [];
    if (placed.length) createSeriesMarkers(main as ISeriesApi<"Line">, placed.map((m) => ({ time: m.time as UTCTimestamp, position: m.side === "buy" ? "belowBar" as const : "aboveBar" as const, shape: m.side === "buy" ? "arrowUp" as const : "arrowDown" as const, color: m.side === "buy" ? pos : neg })));
    c.timeScale().fitContent();
    chart.current = c;
    return () => { c.remove(); chart.current = null; };
  }, [candles, mode, height, themeKey, tf, averages, marks, locale]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl border border-border p-1" role="group" aria-label={t("timeframe")}>
          {timeframes.map((x) => (
            <button key={x} onClick={() => setTf(x)} aria-pressed={x === tf} className={cn("rounded-lg px-2.5 py-1 text-xs font-medium tabular", x === tf ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>{x}</button>
          ))}
        </div>
        <div className="flex gap-1 rounded-xl border border-border p-1">
          {CHART_MODES.map((m) => (
            <button key={m} onClick={() => setMode(m)} aria-pressed={m === mode} data-testid={`chart-${m}`} className={cn("rounded-lg px-2.5 py-1 text-xs", m === mode ? "bg-surface-3 text-fg" : "text-fg-muted")}>{t(m)}</button>
          ))}
          <button onClick={() => setAverages(!averages)} aria-pressed={averages} aria-label={`MA: ${t("averages")}`} title={t("averages")} data-testid="chart-averages" className={cn("rounded-lg px-2.5 py-1 text-xs", averages ? "bg-surface-3 text-fg" : "text-fg-muted")}>MA</button>
        </div>
      </div>
      {averages && <p className="mb-2 flex gap-4 text-[11px] text-fg-muted">{AVERAGES.map((a) => <span key={a.period} className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: `var(${a.color})` }} />{t("averageOf", { n: a.period })}</span>)}</p>}
      <div className="relative" style={{ height }}>
        {((loading && !data) || retrying || directWaiting) && <Skeleton className="absolute inset-0 h-full" />}
        {retrying && <div className="absolute inset-0 flex items-center justify-center text-sm text-fg-muted" data-testid="chart-retrying">{t("busy")}</div>}
        {error && !data && !retrying && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-fg-muted" data-testid="chart-failed">
            <span>{t("loadFailed")} {error.message}</span>
            <Button size="sm" variant="secondary" onClick={() => { setAttempt({ key, n: 0 }); refresh(); }}>{tc("retry")}</Button>
          </div>
        )}
        {directWaiting && <div className="absolute inset-0 flex items-center justify-center text-sm text-fg-muted">{t("busy")}</div>}
        {directFailed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-fg-muted" data-testid="chart-failed">
            <span>{t("loadFailed")} {directNow?.error}</span>
            <Button size="sm" variant="secondary" onClick={() => { setDirect(null); refresh(); }}>{tc("retry")}</Button>
          </div>
        )}
        {data && candles && !candles.length && <div className="absolute inset-0 flex items-center justify-center text-sm text-fg-muted">{t("noData", { provider: data.provider })}</div>}
        <div ref={el} className="h-full w-full" />
      </div>
      <p className="mt-2 text-[11px] text-fg-subtle">{data && t("provider", { provider: data.provider })} · USD · {t("unsupported")}</p>
    </div>
  );
}
