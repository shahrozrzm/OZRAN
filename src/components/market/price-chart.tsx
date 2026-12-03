"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { createChart, CandlestickSeries, HistogramSeries, AreaSeries, type IChartApi, type UTCTimestamp } from "lightweight-charts";
import { Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { cn } from "@/lib/utils";
import type { ChartSeries, Timeframe } from "@/lib/market/types";

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function PriceChart({ assetId, timeframes, height = 380 }: { assetId: string; timeframes: Timeframe[]; height?: number }) {
  const t = useTranslations("market.chart");
  const [tf, setTf] = useState<Timeframe>(timeframes.includes("1h") ? "1h" : timeframes[0]);
  const [mode, setMode] = useState<"candles" | "line">("candles");
  const { data, error, loading } = useApi<ChartSeries>(timeframes.length ? `/api/market/chart/${encodeURIComponent(assetId)}?tf=${tf}` : null, { refreshMs: 60_000 });
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (!el.current || !data?.candles.length) return;
    const c = createChart(el.current, {
      height,
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: cssVar("--fg-muted"), fontFamily: "var(--font-mono-jb), monospace", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: cssVar("--grid-line") }, horzLines: { color: cssVar("--grid-line") } },
      rightPriceScale: { borderColor: cssVar("--border") },
      timeScale: { borderColor: cssVar("--border"), timeVisible: !["1d", "1w", "1M"].includes(tf) },
      crosshair: { mode: 1 },
      localization: { priceFormatter: (p: number) => (p < 0.01 ? p.toPrecision(4) : p.toLocaleString(undefined, { maximumFractionDigits: p < 1 ? 6 : 2 })) },
    });
    const pos = cssVar("--positive");
    const neg = cssVar("--negative");
    const candles = data.candles.map((k) => ({ ...k, time: k.time as UTCTimestamp }));
    if (mode === "candles") {
      c.addSeries(CandlestickSeries, { upColor: pos, downColor: neg, borderVisible: false, wickUpColor: pos, wickDownColor: neg }).setData(candles);
    } else {
      c.addSeries(AreaSeries, { lineColor: cssVar("--accent"), topColor: "rgba(209,176,122,0.25)", bottomColor: "rgba(209,176,122,0)", lineWidth: 2 })
        .setData(candles.map((k) => ({ time: k.time, value: k.close })));
    }
    if (candles.some((k) => k.volume)) {
      const vol = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" } });
      c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      vol.setData(candles.map((k) => ({ time: k.time, value: k.volume ?? 0, color: k.close >= k.open ? `${pos}55` : `${neg}55` })));
    }
    c.timeScale().fitContent();
    chart.current = c;
    return () => { c.remove(); chart.current = null; };
  }, [data, mode, height, resolvedTheme, tf]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl border border-border p-1" role="group" aria-label="Timeframe">
          {timeframes.map((x) => (
            <button key={x} onClick={() => setTf(x)} aria-pressed={x === tf} className={cn("rounded-lg px-2.5 py-1 text-xs font-medium tabular", x === tf ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>{x}</button>
          ))}
        </div>
        <div className="flex gap-1 rounded-xl border border-border p-1">
          {(["candles", "line"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={cn("rounded-lg px-2.5 py-1 text-xs", m === mode ? "bg-surface-3 text-fg" : "text-fg-muted")}>{t(m)}</button>
          ))}
        </div>
      </div>
      <div className="relative" style={{ height }}>
        {loading && !data && <Skeleton className="absolute inset-0 h-full" />}
        {error && <div className="absolute inset-0 flex items-center justify-center text-sm text-fg-muted">{t("loadFailed")} {error.message}</div>}
        {data && !data.candles.length && <div className="absolute inset-0 flex items-center justify-center text-sm text-fg-muted">{t("noData", { provider: data.provider })}</div>}
        <div ref={el} className="h-full w-full" />
      </div>
      <p className="mt-2 text-[11px] text-fg-subtle">{data && t("provider", { provider: data.provider })} · {t("unsupported")}</p>
    </div>
  );
}
