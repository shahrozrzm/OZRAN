"use client";
/** Live prices on the home page, on a card that leans toward the mouse. */
import { useLocale, useTranslations } from "next-intl";
import { motion, useMotionValue, useSpring } from "motion/react";
import { Link } from "@/i18n/navigation";
import { useApi } from "@/lib/client/use-fetch";
import { TokenIcon } from "@/components/market/token-icon";
import { ChangePill, Skeleton } from "@/components/ui/misc";
import { formatUsd } from "@/lib/utils";
import type { MarketToken } from "@/lib/market/types";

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

export function MarketPreview() {
  return <Tilt><LivePreview /></Tilt>;
}
