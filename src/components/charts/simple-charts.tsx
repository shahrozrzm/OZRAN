"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { motion } from "motion/react";
import { formatNumber, formatUsd } from "@/lib/utils";

/** Categorical slots in fixed order (validated palette, light/dark via CSS vars). Never cycled. */
export const SERIES = Array.from({ length: 8 }, (_, i) => `var(--series-${i + 1})`);
const colorFor = (d: Slice, i: number) => (d.other || d.label === "Other" ? "var(--series-other)" : SERIES[i] ?? "var(--series-other)");

/** `other`: the remainder slice (grey), whatever its (translated) label. */
type Slice = { label: string; value: number; other?: boolean };

/** Part-to-whole: at most 7 named slices + "Other"; legend carries labels and values. */
export function AllocationDonut({ data, format = "usd" }: { data: Slice[]; format?: "usd" | "number" | "pct" }) {
  const locale = useLocale();
  const tc = useTranslations("common");
  const [hover, setHover] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  const big = total >= 1e6;
  const fmt = (v: number) => (format === "usd" ? formatUsd(v, locale, { compact: big }) : format === "pct" ? `${formatNumber(v, locale, { maxFrac: 2 })}%` : formatNumber(v, locale));
  const share = (v: number) => `${new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format((v / total) * 100)}%`;
  const R = 70, r = 48, C = 90;
  const ends = data.map((_, i) => data.slice(0, i + 1).reduce((sum, x) => sum + x.value, 0));
  const arcs = data.map((d, i) => {
    const a0 = ((ends[i] - d.value) / total) * Math.PI * 2;
    const a1 = (ends[i] / total) * Math.PI * 2;
    const gap = data.length > 1 ? 0.012 : 0; // 2px surface gap between segments
    const s = a0 + gap, e = Math.max(s, a1 - gap);
    // Rounded so server and browser engines (whose sin/cos can differ in the last digit) render the same path.
    const r3 = (x: number) => Math.round(x * 1000) / 1000;
    const p = (ang: number, rad: number) => `${r3(C + rad * Math.sin(ang))} ${r3(C - rad * Math.cos(ang))}`;
    const large = e - s > Math.PI ? 1 : 0;
    return { d: `M${p(s, R)} A${R} ${R} 0 ${large} 1 ${p(e, R)} L${p(e, r)} A${r} ${r} 0 ${large} 0 ${p(s, r)} Z`, color: colorFor(d, i), ...d };
  });
  const active = hover != null ? data[hover] : null;
  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row">
      <svg viewBox="0 0 180 180" className="size-44 shrink-0" role="img" aria-label={tc("shareChart")}>
        {arcs.map((a, i) => (
          <motion.path key={a.label} d={a.d} fill={a.color} initial={{ opacity: 0 }} animate={{ opacity: hover == null || hover === i ? 1 : 0.35 }} transition={{ duration: 0.3, delay: hover == null ? i * 0.05 : 0 }}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0} className="outline-none">
            <title>{`${a.label}: ${fmt(a.value)} (${share(a.value)})`}</title>
          </motion.path>
        ))}
        <text x={C} y={C - 4} textAnchor="middle" className="fill-[var(--fg)] font-display text-[13px] font-semibold">{active ? share(active.value) : fmt(total)}</text>
        <text x={C} y={C + 13} textAnchor="middle" className="fill-[var(--fg-muted)] text-[9px]">{active ? active.label : tc("total")}</text>
      </svg>
      <ul className="w-full space-y-1.5 text-sm">
        {arcs.map((a, i) => (
          <li key={a.label} className="flex items-center gap-2" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: a.color }} />
            <span className="min-w-0 flex-1 truncate text-fg">{a.label}</span>
            <span className="tabular text-fg-muted" dir="ltr">{fmt(a.value)}</span>
            {format !== "pct" && <span className="w-14 text-end tabular text-fg-subtle">{share(a.value)}</span>}
          </li>
        ))}
      </ul>
      <div className="sr-only"><table><tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td><td>{fmt(d.value)}</td></tr>)}</tbody></table></div>
    </div>
  );
}

/** Single-series magnitude bars with hover tooltip. Bars anchored to the baseline, 2px gaps. */
export function BarSeries({ data, height = 160, format }: { data: { label: string; value: number }[]; height?: number; format?: (v: number) => string }) {
  const locale = useLocale();
  const tc = useTranslations("common");
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.value), 1);
  const fmt = format ?? ((v: number) => formatNumber(v, locale));
  const w = 100 / data.length;
  return (
    <div className="relative">
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label={tc("barChart")}>
        <line x1="0" x2="100" y1={height - 0.5} y2={height - 0.5} stroke="var(--border-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {data.map((d, i) => {
          const h = (d.value / max) * (height - 8);
          return (
            <g key={d.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={i * w} y={0} width={w} height={height} fill="transparent" />
              <motion.rect x={i * w + w * 0.12} width={w * 0.76} rx="0.6" fill="var(--series-1)" opacity={hover == null || hover === i ? 1 : 0.45}
                initial={{ y: height, height: 0 }} animate={{ y: height - h, height: h }} transition={{ duration: 0.5, delay: i * 0.015 }} />
            </g>
          );
        })}
      </svg>
      {hover != null && (
        <div className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-border bg-bg-elevated px-2.5 py-1.5 text-xs shadow-lg" style={{ left: `${(hover + 0.5) * w}%` }}>
          <p className="text-fg-muted">{data[hover].label}</p><p className="font-medium tabular text-fg">{fmt(data[hover].value)}</p>
        </div>
      )}
      <div className="mt-1 flex justify-between text-[10px] text-fg-subtle" dir="ltr"><span>{data[0]?.label}</span><span>{data[data.length - 1]?.label}</span></div>
      <div className="sr-only"><table><tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td><td>{fmt(d.value)}</td></tr>)}</tbody></table></div>
    </div>
  );
}

/**
 * A few series over the same x steps (one y axis), with a crosshair tooltip. Legend always shown (>= 2 series);
 * colors follow the series order, never cycled. A hidden table carries the values for screen readers.
 */
export function MultiLine({ series, height = 200, format, xLabel }: { series: { label: string; values: number[] }[]; height?: number; format?: (v: number) => string; xLabel?: (i: number) => string }) {
  const locale = useLocale();
  const [hover, setHover] = useState<number | null>(null);
  const n = Math.max(...series.map((s) => s.values.length), 1);
  const all = series.flatMap((s) => s.values).filter(Number.isFinite);
  const lo = Math.min(...all, 0), hi = Math.max(...all, 0);
  const span = hi - lo || 1;
  const fmt = format ?? ((v: number) => formatNumber(v, locale, { maxFrac: 2 }));
  const W = 100, pad = 6;
  const x = (i: number) => (n === 1 ? W / 2 : (i / (n - 1)) * W);
  const y = (v: number) => pad + (1 - (v - lo) / span) * (height - pad * 2);
  return (
    <div className="space-y-2">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {series.map((s, i) => <li key={s.label} className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: SERIES[i] }} /><span className="text-fg-muted">{s.label}</span></li>)}
      </ul>
      <div className="relative" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label={series.map((s) => s.label).join(", ")}
          onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.round(((e.clientX - r.left) / r.width) * (n - 1))); }}>
          {lo < 0 && hi > 0 && <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--border-strong)" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
          {series.map((s, i) => (
            <polyline key={s.label} fill="none" stroke={SERIES[i]} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round"
              points={s.values.map((v, j) => `${x(j)},${y(v)}`).join(" ")} />
          ))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={height} stroke="var(--border-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
        </svg>
        {hover != null && (
          <div className="pointer-events-none absolute top-0 z-10 rounded-lg border border-border bg-bg-elevated px-2.5 py-1.5 text-xs shadow-lg" style={{ [x(hover) > 60 ? "right" : "left"]: `${x(hover) > 60 ? 100 - x(hover) : x(hover)}%` }}>
            {xLabel && <p className="text-fg-subtle">{xLabel(hover)}</p>}
            {series.map((s, i) => <p key={s.label} className="flex items-center gap-1.5 tabular" dir="ltr"><span className="size-2 rounded-sm" style={{ background: SERIES[i] }} />{fmt(s.values[hover] ?? NaN)}</p>)}
          </div>
        )}
        <div className="mt-1 flex justify-between text-[10px] text-fg-subtle" dir="ltr"><span>{fmt(lo)}</span><span>{fmt(hi)}</span></div>
      </div>
      <div className="sr-only"><table><tbody>{series.map((s) => <tr key={s.label}><td>{s.label}</td><td>{s.values.map(fmt).join(", ")}</td></tr>)}</tbody></table></div>
    </div>
  );
}
