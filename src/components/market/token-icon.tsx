"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";

export function TokenIcon({ src, symbol, size = 28, className }: { src?: string | null; symbol: string; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size };
  if (!src || broken) {
    return (
      <span style={style} className={cn("inline-flex shrink-0 items-center justify-center rounded-full border border-border bg-surface-3 font-display text-[10px] font-semibold text-fg-muted", className)}>
        {symbol.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2).toUpperCase() || "?"}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" style={style} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={cn("shrink-0 rounded-full bg-surface-3 object-cover", className)} />
  );
}
