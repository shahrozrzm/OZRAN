import { useId } from "react";
import { cn } from "@/lib/utils";

/** OZRAN mark: a hexagonal frame (the ledger) around a solid core (the vision). */
export function LogoMark({ className }: { className?: string }) {
  // Its own gradient id: with a shared one, a copy hidden with display:none (sign-in page on a phone) blanked the others.
  const id = useId();
  const metal = `url(#${id})`;
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8", className)} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--metal-1)" />
          <stop offset=".5" stopColor="var(--metal-3)" />
          <stop offset="1" stopColor="var(--metal-2)" />
        </linearGradient>
      </defs>
      <path d="M32 6 54.5 19v26L32 58 9.5 45V19z" fill="none" stroke={metal} strokeWidth="3.2" strokeLinejoin="round" />
      <path d="M32 6v13M54.5 19 43 25.5M54.5 45 43 38.5M32 58V45M9.5 45 21 38.5M9.5 19 21 25.5" stroke={metal} strokeWidth="1.4" opacity=".55" />
      <path d="M32 19 43 25.5v13L32 45 21 38.5v-13z" fill={metal} />
    </svg>
  );
}

export function Logo({ className, withTicker }: { className?: string; withTicker?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)} dir="ltr">
      <LogoMark />
      <span lang="en" className="font-display text-[17px] font-semibold tracking-[0.22em]">OZRAN</span>
      {withTicker && <span className="rounded-md border border-border px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">$OZRN</span>}
    </span>
  );
}
