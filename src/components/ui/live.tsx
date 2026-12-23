"use client";
/**
 * Live, animated building blocks. All of them respect the user's motion preference through the app's MotionConfig
 * (Settings → motion) and the device's reduced-motion flag (unless "Keep moving" is on), and render the final value on
 * the server so there is no hydration mismatch.
 */
import { useEffect, useId, useRef } from "react";
import { useLocale } from "next-intl";
import { animate, motion, useInView, useMotionValue, useTransform } from "motion/react";
import { useDeviceReducedMotion } from "@/lib/client/reduced-motion";
import { cn, formatNumber } from "@/lib/utils";
import { DURATION, EASE_OUT, RISE_PX } from "@/lib/motion";
import { useMounted } from "@/lib/client/use-mounted";
import { useNow } from "@/lib/client/use-now";

/**
 * A number that rolls to its new value. `format` turns the raw number into text (locale, units).
 * `from` makes it count up from that value when it first appears (for data that loads after the page).
 */
export function AnimatedNumber({ value, format, className, duration = 0.9, from }: { value: number; format: (v: number) => string; className?: string; duration?: number; from?: number }) {
  const reduce = useDeviceReducedMotion();
  const mv = useMotionValue(from !== undefined && !reduce ? from : value);
  const text = useTransform(mv, (v) => format(v));
  const first = useRef(true);
  useEffect(() => {
    const firstRun = first.current;
    first.current = false;
    if (reduce || (firstRun && from === undefined)) { mv.set(value); return; }
    const c = animate(mv, value, { duration, ease: [0.22, 1, 0.36, 1] });
    return () => c.stop();
  }, [value, reduce, duration, mv]); // eslint-disable-line react-hooks/exhaustive-deps -- `from` only matters on the first run
  // The server and the first client render show the final value as plain text (same string on both).
  const mounted = useMounted();
  return <span className={cn("tabular", className)}>{mounted ? <motion.span>{text}</motion.span> : format(value)}</span>;
}

/** A pulsing dot that says "this updates by itself". */
export function LiveDot({ tone = "positive", className, label }: { tone?: "positive" | "warning" | "negative" | "signal"; className?: string; label?: string }) {
  const color = { positive: "bg-positive", warning: "bg-warning", negative: "bg-negative", signal: "bg-signal" }[tone];
  return (
    <span className={cn("relative inline-flex size-2.5 shrink-0", className)} role={label ? "status" : undefined} aria-label={label}>
      <span className={cn("absolute inset-0 animate-ping rounded-full opacity-60 motion-reduce:hidden", color)} />
      <span className={cn("relative inline-flex size-2.5 rounded-full", color)} />
    </span>
  );
}

function parts(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

/** Ticks every second to `target` (unix seconds). Renders nothing time-dependent until mounted. */
export function Countdown({ target, labels, className, onDone }: { target: number; labels: { d: string; h: string; m: string; s: string }; className?: string; onDone?: () => void }) {
  const now = useNow();
  const done = now !== null && now >= target;
  useEffect(() => { if (done) onDone?.(); }, [done, onDone]);
  const p = parts(now === null ? 0 : target - now);
  const cells = [[p.d, labels.d], [p.h, labels.h], [p.m, labels.m], [p.s, labels.s]] as const;
  return (
    <div className={cn("flex gap-2", className)} dir="ltr" aria-live="off">
      {cells.map(([v, l], i) => (
        <div key={i} className="grid min-w-12 place-items-center rounded-xl border border-border bg-surface-2/60 px-2 py-1.5 backdrop-blur">
          <span key={now === null ? "x" : v} className="tabular font-display text-lg font-semibold leading-none animate-[tick_.35s_ease-out] motion-reduce:animate-none">{now === null ? "--" : String(v).padStart(2, "0")}</span>
          <span className="mt-1 text-[10px] uppercase tracking-wider text-fg-subtle">{l}</span>
        </div>
      ))}
    </div>
  );
}

/** Circular progress with an optional marker (for example the soft cap). `value` and `marker` are 0–1. */
export function ProgressRing({ value, marker, size = 176, stroke = 12, children, className }: { value: number; marker?: number; size?: number; stroke?: number; children?: React.ReactNode; className?: string }) {
  const grad = useId(); // one per drawing: a hidden copy with the same id would blank this one
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.min(1, Math.max(0, value));
  const m = marker === undefined ? null : Math.min(1, Math.max(0, marker));
  const reduce = useDeviceReducedMotion();
  // Marker position: rounded so server and browser render the same coordinates.
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  const mx = m === null ? 0 : r3(size / 2 + r * Math.sin(m * 2 * Math.PI));
  const my = m === null ? 0 : r3(size / 2 - r * Math.cos(m * 2 * Math.PI));
  return (
    <div className={cn("relative grid place-items-center", className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90 rtl:rotate-90 rtl:-scale-x-100" aria-hidden>
        <defs>
          <linearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" />
            <stop offset="100%" stopColor="var(--color-positive)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-surface-3)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#${grad})`} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} initial={false} animate={{ strokeDashoffset: c * (1 - v) }} transition={reduce ? { duration: 0 } : { duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
          style={{ filter: "drop-shadow(0 0 6px color-mix(in oklab, var(--color-accent) 45%, transparent))" }}
        />
      </svg>
      {m !== null && <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="pointer-events-none absolute inset-0 rtl:-scale-x-100" aria-hidden><circle cx={mx} cy={my} r={stroke / 2 + 2} fill="var(--color-bg)" stroke="var(--color-warning)" strokeWidth={3} /></svg>}
      <div className="relative grid place-items-center text-center">{children}</div>
    </div>
  );
}

/** Fades and lifts its children in when they scroll into view (once). */
export function Reveal({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  return (
    <motion.div ref={ref} data-no-reveal className={className} initial={{ opacity: 0, y: RISE_PX }} animate={seen ? { opacity: 1, y: 0 } : undefined} transition={{ duration: DURATION.slow, delay, ease: EASE_OUT }}>
      {children}
    </motion.div>
  );
}

/** Card wrapper with a cursor-following glow and a small lift on hover (pointer devices only). */
export function GlowCard({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={ref}
      onPointerMove={(e) => {
        const el = ref.current; if (!el || e.pointerType !== "mouse") return;
        const b = el.getBoundingClientRect();
        el.style.setProperty("--gx", `${e.clientX - b.left}px`);
        el.style.setProperty("--gy", `${e.clientY - b.top}px`);
      }}
      className={cn("glow-card group/glow relative h-full rounded-[var(--radius-card,1.25rem)] transition-transform duration-300 motion-safe:hover:-translate-y-1", className)}
    >
      {children}
    </div>
  );
}

/** A semicircle score dial (0–100) with an animated needle arc. */
export function ScoreDial({ score, grade, label, size = 200 }: { score: number; grade: string; label: string; size?: number }) {
  const reduce = useDeviceReducedMotion();
  const stroke = 14, r = (size - stroke) / 2, half = Math.PI * r;
  const tone = score >= 90 ? "var(--color-positive)" : score >= 75 ? "var(--color-accent)" : score >= 60 ? "var(--color-warning)" : "var(--color-negative)";
  const h = size / 2 + stroke;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: h }}>
      <svg width={size} height={h} viewBox={`0 0 ${size} ${h}`} className="absolute inset-0" aria-hidden>
        <path d={`M ${stroke / 2} ${size / 2} A ${r} ${r} 0 0 1 ${size - stroke / 2} ${size / 2}`} fill="none" stroke="var(--color-surface-3)" strokeWidth={stroke} strokeLinecap="round" />
        <motion.path
          d={`M ${stroke / 2} ${size / 2} A ${r} ${r} 0 0 1 ${size - stroke / 2} ${size / 2}`} fill="none" stroke={tone} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={half} initial={{ strokeDashoffset: half }} animate={{ strokeDashoffset: half * (1 - score / 100) }}
          transition={reduce ? { duration: 0 } : { duration: 1.4, ease: [0.22, 1, 0.36, 1], delay: 0.15 }}
          style={{ filter: `drop-shadow(0 0 8px ${tone})` }}
        />
      </svg>
      <div className="absolute bottom-1 grid place-items-center">
        <span className="font-display text-5xl font-semibold leading-none" style={{ color: tone }}>{grade}</span>
        <span className="mt-1 text-xs text-fg-muted"><span className="tabular font-semibold text-fg">{score}</span>/100 · {label}</span>
      </div>
    </div>
  );
}

/**
 * Semicircle gauge from a negative to a positive colour with a needle at `value` (0–100). The needle angle is
 * rounded so server and browser render identical SVG.
 */
export function PulseGauge({ value, label, sub, size = 220 }: { value: number; label: string; sub?: React.ReactNode; size?: number }) {
  const grad = useId(); // one per drawing: a hidden copy with the same id would blank this one
  const locale = useLocale();
  const reduce = useDeviceReducedMotion();
  const stroke = 16, r = (size - stroke) / 2, cx = size / 2, cy = size / 2;
  const v = Math.min(100, Math.max(0, value));
  const h = size / 2 + stroke + 4;
  const angle = Math.round((-90 + (v / 100) * 180) * 10) / 10;
  return (
    <div className="flex flex-col items-center" style={{ width: size }} role="img" aria-label={`${label}: ${Math.round(v)}/100`}>
      <svg width={size} height={h} viewBox={`0 0 ${size} ${h}`} aria-hidden>
        <defs>
          <linearGradient id={grad} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--color-negative)" />
            <stop offset="50%" stopColor="var(--color-warning)" />
            <stop offset="100%" stopColor="var(--color-positive)" />
          </linearGradient>
        </defs>
        <path d={`M ${stroke / 2} ${cy} A ${r} ${r} 0 0 1 ${size - stroke / 2} ${cy}`} fill="none" stroke={`url(#${grad})`} strokeWidth={stroke} strokeLinecap="round" opacity={0.9} />
        <motion.g style={{ transformBox: "view-box", originX: `${cx}px`, originY: `${cy}px` }} initial={{ rotate: -90 }} animate={{ rotate: angle }} transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 60, damping: 14 }}>
          <line x1={cx} y1={cy} x2={cx} y2={stroke + 6} stroke="var(--color-fg)" strokeWidth={3} strokeLinecap="round" />
        </motion.g>
        <circle cx={cx} cy={cy} r={7} fill="var(--color-fg)" />
      </svg>
      <div className="-mt-1 grid place-items-center">
        <span className="tabular font-display text-3xl font-semibold leading-none">{formatNumber(Math.round(v), locale)}</span>
        <span className="mt-1 text-xs font-medium">{label}</span>
        {sub && <span className="text-[11px] text-fg-subtle">{sub}</span>}
      </div>
    </div>
  );
}

/** An endless, pausable marquee. Children are rendered twice for a seamless loop; reduced motion shows a scroll row. */
export function Ticker({ children, className, seconds = 40, label }: { children: React.ReactNode; className?: string; seconds?: number; label: string }) {
  return (
    <div className={cn("ticker group relative min-w-0 overflow-hidden", className)} role="region" aria-label={label}>
      <div className="ticker-track flex w-max group-hover:[animation-play-state:paused]" style={{ animationDuration: `${seconds}s` }}>
        <div className="flex gap-3 pe-3">{children}</div>
        <div className="flex gap-3 pe-3" aria-hidden inert>{children}</div>
      </div>
    </div>
  );
}
