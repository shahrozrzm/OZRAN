"use client";
import { useRef } from "react";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { motion, useMotionValue, useScroll, useSpring, useTransform } from "motion/react";
import { ArrowUpRight, Rocket, Wallet } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { WalletButton } from "@/components/shell/wallet-button";
import { useApi } from "@/lib/client/use-fetch";
import { TokenIcon } from "@/components/market/token-icon";
import { ChangePill, Skeleton } from "@/components/ui/misc";
import { formatUsd } from "@/lib/utils";
import type { MarketToken } from "@/lib/market/types";

// The 3D core is a WebGL canvas: browser only, loaded after the hero text.
const QuantumCore = dynamic(() => import("@/components/fx/quantum-core").then((m) => m.QuantumCore), { ssr: false });

/** Abstract hexagonal lattice — the ledger as geometry. Pure SVG, GPU-friendly transforms only. */
function Lattice() {
  const hexes: { x: number; y: number; d: number }[] = [];
  for (let r = 0; r < 9; r++) for (let c = 0; c < 14; c++) hexes.push({ x: c * 86 + (r % 2) * 43, y: r * 74, d: (r * 14 + c) % 7 });
  const path = (x: number, y: number, s = 40) => {
    const pts = Array.from({ length: 6 }, (_, i) => {
      const a = (Math.PI / 3) * i + Math.PI / 6;
      return `${(x + s * Math.cos(a)).toFixed(1)},${(y + s * Math.sin(a)).toFixed(1)}`;
    });
    return `M${pts.join("L")}Z`;
  };
  return (
    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1200 660" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <radialGradient id="hero-fade" cx="50%" cy="35%" r="65%">
          <stop offset="0" stopColor="white" stopOpacity="1" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="hero-mask"><rect width="1200" height="660" fill="url(#hero-fade)" /></mask>
        <linearGradient id="hero-metal" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="var(--metal-1)" />
          <stop offset=".5" stopColor="var(--metal-3)" />
          <stop offset="1" stopColor="var(--metal-2)" />
        </linearGradient>
      </defs>
      <g mask="url(#hero-mask)">
        {hexes.map((h, i) => (
          <path key={i} d={path(h.x, h.y)} fill="none" stroke="var(--border-strong)" strokeWidth="1" />
        ))}
        {hexes.filter((_, i) => i % 9 === 3).map((h, i) => (
          <motion.path
            key={`a${i}`}
            d={path(h.x, h.y)}
            fill="none"
            stroke="url(#hero-metal)"
            strokeWidth="1.4"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 0.9, 0] }}
            transition={{ duration: 5, delay: h.d * 0.9, repeat: Infinity, repeatDelay: 3 }}
          />
        ))}
      </g>
    </svg>
  );
}

function LivePreview() {
  const t = useTranslations("landing");
  const locale = useLocale();
  const { data, error, loading } = useApi<{ items: MarketToken[] }>("/api/market/tokens?category=top&pageSize=6", { refreshMs: 60_000 });
  return (
    <div className="card glass glow-ring relative overflow-hidden p-1.5">
      <div className="flex items-center justify-between px-4 pt-3 pb-2">
        <p className="text-xs font-medium text-fg-muted">{t("livePreview")}</p>
        <span className="flex items-center gap-1.5 text-[11px] text-positive"><span className="size-1.5 animate-pulse rounded-full bg-positive" />LIVE</span>
      </div>
      <div className="rounded-xl border border-border bg-surface/80">
        {loading && Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-0"><Skeleton className="size-7 rounded-full" /><Skeleton className="h-3 w-24" /><Skeleton className="ms-auto h-3 w-16" /></div>
        ))}
        {error && <p className="px-4 py-10 text-center text-sm text-fg-muted">{error.message}</p>}
        {data?.items.map((tk) => (
          <Link key={tk.id} href={`/app/market/${tk.id}`} className="flex items-center gap-3 border-b border-border px-4 py-2.5 transition-colors last:border-0 hover:bg-surface-2">
            <TokenIcon src={tk.icon} symbol={tk.symbol} size={26} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{tk.symbol}</span>
              <span className="block truncate text-[11px] text-fg-subtle">{tk.name}</span>
            </span>
            <span className="ms-auto text-end">
              <span className="block text-sm tabular" dir="ltr">{formatUsd(tk.priceUsd, locale)}</span>
              <span className="block text-[11px]"><ChangePill value={tk.change24h} locale={locale} /></span>
            </span>
          </Link>
        ))}
      </div>
      <p className="px-4 py-2 text-[10px] text-fg-subtle">{t("livePreviewNote")}</p>
    </div>
  );
}

/** Follows the pointer with a small 3D tilt (pointer devices only; springs settle back on leave). */
function Tilt({ children }: { children: React.ReactNode }) {
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const sx = useSpring(rx, { stiffness: 150, damping: 18 });
  const sy = useSpring(ry, { stiffness: 150, damping: 18 });
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || document.documentElement.dataset.motion !== "full") return;
    const r = e.currentTarget.getBoundingClientRect();
    ry.set(((e.clientX - r.left) / r.width - 0.5) * 8);
    rx.set(-((e.clientY - r.top) / r.height - 0.5) * 8);
  };
  const reset = () => { rx.set(0); ry.set(0); };
  return (
    <motion.div onPointerMove={onMove} onPointerLeave={reset} style={{ rotateX: sx, rotateY: sy, transformPerspective: 1200 }}>
      {children}
    </motion.div>
  );
}

export function Hero() {
  const t = useTranslations("landing");
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], [0, 120]);
  const opacity = useTransform(scrollYProgress, [0, 0.8], [1, 0]);
  const words = t("headline").split(" ");

  return (
    <section ref={ref} className="relative isolate overflow-hidden pt-28 pb-20 sm:pt-36 lg:pb-28">
      <motion.div style={{ y }} className="absolute inset-0 -z-10"><Lattice /></motion.div>
      <div className="absolute inset-x-0 top-0 -z-10 h-[520px] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,color-mix(in_oklab,var(--accent)_16%,transparent),transparent_70%)]" />
      {/* Slow colour fields: depth without distracting. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="aurora absolute -top-24 start-[8%] size-[420px] rounded-full bg-[color-mix(in_oklab,var(--accent)_22%,transparent)] blur-[110px]" />
        <div className="aurora absolute top-40 end-[4%] size-[360px] rounded-full bg-[color-mix(in_oklab,var(--signal)_16%,transparent)] blur-[110px] [animation-delay:-9s]" />
      </div>
      <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 sm:px-8 lg:grid-cols-[1.15fr_0.85fr]">
        <motion.div style={{ opacity }}>
          <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}
            className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-surface/60 px-3 py-1 text-xs text-fg-muted backdrop-blur">
            <span className="size-1.5 rounded-full bg-metal" /> {t("badge")}
          </motion.p>
          <h1 className="font-display text-[clamp(2.4rem,7vw,5.2rem)] font-semibold leading-[0.98] tracking-[-0.03em]">
            {words.map((w, i) => (
              <motion.span key={i} className={`inline-block ${i % 2 === 1 ? "text-metal" : ""}`} initial={{ opacity: 0, y: 28, filter: "blur(8px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: 0.8, delay: 0.15 + i * 0.12, ease: [0.2, 0.8, 0.2, 1] }}>
                {w}&nbsp;
              </motion.span>
            ))}
          </h1>
          <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.7 }}
            className="mt-6 max-w-xl text-lg leading-relaxed text-fg-muted">
            {t("sub")}
          </motion.p>
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.85 }} className="mt-9 flex flex-wrap items-center gap-3">
            <Button size="lg" variant="primary" asChild><Link href="/app">{t("explore")} <ArrowUpRight className="rtl:-scale-x-100" /></Link></Button>
            <Button size="lg" variant="metal" asChild><Link href="/app/create"><Rocket /> {t("launchToken")}</Link></Button>
            <span className="inline-flex"><WalletButton variant="outline" className="h-12 rounded-xl px-5 text-[15px]" /></span>
          </motion.div>
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.2 }} className="mt-8 flex items-center gap-2 text-sm text-fg-subtle">
            <Wallet className="size-4" /> {t("philosophy")}
          </motion.p>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 30, rotateX: 8 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} transition={{ duration: 1, delay: 0.4, ease: [0.2, 0.8, 0.2, 1] }} style={{ transformPerspective: 1200 }}>
          <div className="relative">
            {/* Sits behind the live card and spills past its edges; pointer-events none so the card stays usable.
                On phones it is kept smaller: the part past the screen edge would still cost GPU time. */}
            <QuantumCore className="quantum-core pointer-events-none absolute left-1/2 top-1/2 -z-10 aspect-square w-[125%] sm:w-[min(175%,860px)] -translate-x-1/2 -translate-y-1/2" />
            <Tilt><LivePreview /></Tilt>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
