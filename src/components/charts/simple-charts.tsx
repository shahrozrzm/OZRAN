"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { motion } from "motion/react";
import { formatNumber, formatUsd } from "@/lib/utils";

/** Categorical slots in fixed order (validated palette, light/dark via CSS vars). Never cycled. */
export const SERIES = Array.from({ length: 8 }, (_, i) => `var(--series-${i + 1})`);
const colorFor = (label: string, i: number) => (label === "Other" ? "var(--series-other)" : SERIES[i] ?? "var(--series-other)");

type Slice = { label: string; value: number };

/** Part-to-whole: at most 7 named slices + "Other"; legend carries labels and values. */
export function AllocationDonut({ data, format = "usd" }: { data: Slice[]; format?: "usd" | "number" | "pct" }) {
  const locale = useLocale();
  const [hover, setHover] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  const big = total >= 1e6;
  const fmt = (v: number) => (format === "usd" ? formatUsd(v, locale, { compact: big }) : format === "pct" ? `${formatNumber(v, locale, { maxFrac: 2 })}%` : formatNumber(v, locale));
  const R = 70, r = 48, C = 90;
  const ends = data.map((_, i) => data.slice(0, i + 1).reduce((sum, x) => sum + x.value, 0));
  const arcs = data.map((d, i) => {
    const a0 = ((ends[i] - d.value) / total) * Math.PI * 2;
    const a1 = (ends[i] / total) * Math.PI * 2;
    const gap = data.length > 1 ? 0.012 : 0; // 2px surface gap between segments
    const s = a0 + gap, e = Math.max(s, a1 - gap);
    const p = (ang: number, rad: number) => `${C + rad * Math.sin(ang)} ${C - rad * Math.cos(ang)}`;
    const large = e - s > Math.PI ? 1 : 0;
    return { d: `M${p(s, R)} A${R} ${R} 0 ${large} 1 ${p(e, R)} L${p(e, r)} A${r} ${r} 0 ${large} 0 ${p(s, r)} Z`, color: colorFor(d.label, i), ...d };
  });
  const active = hover != null ? data[hover] : null;
  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row">
      <svg viewBox="0 0 180 180" className="size-44 shrink-0" role="img" aria-label="Allocation">
        {arcs.map((a, i) => (
          <motion.path key={a.label} d={a.d} fill={a.color} initial={{ opacity: 0 }} animate={{ opacity: hover == null || hover === i ? 1 : 0.35 }} transition={{ duration: 0.3, delay: hover == null ? i * 0.05 : 0 }}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0} className="outline-none">
            <title>{`${a.label}: ${fmt(a.value)} (${((a.value / total) * 100).toFixed(1)}%)`}</title>
          </motion.path>
        ))}
        <text x={C} y={C - 4} textAnchor="middle" className="fill-[var(--fg)] font-display text-[13px] font-semibold">{active ? `${((active.value / total) * 100).toFixed(1)}%` : fmt(total)}</text>
        <text x={C} y={C + 13} textAnchor="middle" className="fill-[var(--fg-muted)] text-[9px]">{active ? active.label : "Total"}</text>
      </svg>
      <ul className="w-full space-y-1.5 text-sm">
        {arcs.map((a, i) => (
          <li key={a.label} className="flex items-center gap-2" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: a.color }} />
            <span className="min-w-0 flex-1 truncate text-fg">{a.label}</span>
            <span className="tabular text-fg-muted" dir="ltr">{fmt(a.value)}</span>
            {format !== "pct" && <span className="w-14 text-end tabular text-fg-subtle">{((a.value / total) * 100).toFixed(1)}%</span>}
          </li>
        ))}
      </ul>
      <table className="sr-only"><tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td><td>{fmt(d.value)}</td></tr>)}</tbody></table>
    </div>
  );
}

/** Single-series magnitude bars with hover tooltip. Bars anchored to the baseline, 2px gaps. */
export function BarSeries({ data, height = 160, format }: { data: { label: string; value: number }[]; height?: number; format?: (v: number) => string }) {
  const locale = useLocale();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.value), 1);
  const fmt = format ?? ((v: number) => formatNumber(v, locale));
  const w = 100 / data.length;
  return (
    <div className="relative">
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} role="img" aria-label="Bar chart">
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
      <table className="sr-only"><tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td><td>{fmt(d.value)}</td></tr>)}</tbody></table>
    </div>
  );
}
