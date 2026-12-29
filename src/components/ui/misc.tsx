"use client";
import { useState } from "react";
import { Switch as S, Tabs as T, Progress as P } from "radix-ui";
import { Check, Copy, ExternalLink, AlertTriangle, Inbox, Info, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn, copyText, shortAddress } from "@/lib/utils";
import { Button } from "./button";

export function Switch({ className, ...p }: React.ComponentProps<typeof S.Root>) {
  return (
    <S.Root className={cn("relative h-6 w-11 shrink-0 rounded-full border border-border bg-surface-3 transition-colors data-[state=checked]:border-accent/50 data-[state=checked]:bg-accent disabled:opacity-50", className)} {...p}>
      {/* Positioned from a physical edge (left, or right in RTL) so the knob always stays inside the track. */}
      <S.Thumb className="absolute left-0.5 top-1/2 block size-5 -translate-y-1/2 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-5 rtl:left-auto rtl:right-0.5 rtl:data-[state=checked]:-translate-x-5" />
    </S.Root>
  );
}

export const Tabs = T.Root;
export function TabsList({ className, ...p }: React.ComponentProps<typeof T.List>) {
  return <T.List className={cn("inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-surface-2/60 p-1 scrollbar-thin", className)} {...p} />;
}
export function TabsTrigger({ className, ...p }: React.ComponentProps<typeof T.Trigger>) {
  // Radix points aria-controls at the panel id, but inactive panels are not mounted (and filter-style tab bars have
  // no panel at all), which leaves a dangling reference (axe: aria-valid-attr-value). The attribute is optional in the
  // ARIA tabs pattern; panels still reference their tab through aria-labelledby.
  return <T.Trigger aria-controls={undefined} className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm text-fg-muted transition-colors hover:text-fg data-[state=active]:bg-surface data-[state=active]:text-fg data-[state=active]:shadow-sm", className)} {...p} />;
}
export const TabsContent = T.Content;

export function Progress({ value, className, tone = "metal", grow, label }: { value: number; className?: string; tone?: "metal" | "positive" | "signal"; grow?: boolean; /** Accessible name; every progress bar needs one (WCAG 4.1.2). */ label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <P.Root value={v} aria-label={label} className={cn("relative h-2 overflow-hidden rounded-full bg-surface-3", className)}>
      <P.Indicator
        className={cn("h-full rounded-full transition-[width] duration-700 ease-out", grow && "progress-grow", tone === "metal" ? "bg-metal" : tone === "positive" ? "bg-positive" : "bg-signal")}
        style={{ width: `${v}%` }}
      />
    </P.Root>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton h-4", className)} aria-hidden />;
}

export function EmptyState({ icon, title, description, action, className }: { icon?: React.ReactNode; title: string; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-2xl border border-dashed border-border px-6 py-12 text-center", className)}>
      <div className="mb-3 flex size-11 items-center justify-center rounded-2xl border border-border bg-surface-2 text-fg-muted">{icon ?? <Inbox className="size-5" />}</div>
      <p className="font-medium">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-fg-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ title, message, onRetry, className, error }: { title?: string; message?: string; onRetry?: () => void; className?: string; /** When given and it is a 404, the card says "Not found" and offers no retry. */ error?: unknown }) {
  const t = useTranslations("common");
  const notFound = (error as { status?: unknown } | null | undefined)?.status === 404;
  if (notFound) { title = title ?? t("notFound"); onRetry = undefined; }
  return (
    <div role="alert" className={cn("flex flex-col items-center justify-center rounded-2xl border border-negative/25 bg-negative/5 px-6 py-10 text-center", className)}>
      <AlertTriangle className="mb-2 size-5 text-negative" />
      <p className="font-medium">{title ?? t("errorTitle")}</p>
      {message && <p className="mt-1 max-w-md text-sm text-fg-muted">{message}</p>}
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          <RefreshCw /> {t("retry")}
        </Button>
      )}
    </div>
  );
}

export function Notice({ tone = "neutral", title, children, icon, className }: { tone?: "neutral" | "warning" | "negative" | "signal" | "positive"; title?: React.ReactNode; children?: React.ReactNode; icon?: React.ReactNode; className?: string }) {
  const tones = {
    neutral: "border-border bg-surface-2/60",
    warning: "border-warning/30 bg-warning/8",
    negative: "border-negative/30 bg-negative/8",
    signal: "border-accent/30 bg-accent/6",
    positive: "border-positive/30 bg-positive/8",
  };
  const iconTone = { neutral: "text-fg-muted", warning: "text-warning", negative: "text-negative", signal: "text-accent", positive: "text-positive" };
  // Only a warning or an error gets the warning triangle; everything else is information.
  const Icon = tone === "warning" || tone === "negative" ? AlertTriangle : tone === "positive" ? Check : Info;
  return (
    <div className={cn("flex gap-3 rounded-xl border p-3.5 text-sm", tones[tone], className)}>
      <span className={cn("mt-0.5 shrink-0 [&_svg]:size-4", iconTone[tone])}>{icon ?? <Icon />}</span>
      <div className="min-w-0">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={cn("text-fg-muted", title && "mt-0.5")}>{children}</div>}
      </div>
    </div>
  );
}

export function CopyButton({ value, className, label }: { value: string; className?: string; label?: string }) {
  const [done, setDone] = useState<"copied" | "copyFailed" | null>(null);
  const t = useTranslations("common");
  return (
    <button
      type="button"
      onClick={async () => {
        setDone((await copyText(value)) ? "copied" : "copyFailed");
        setTimeout(() => setDone(null), 1400);
      }}
      className={cn("hit inline-flex items-center rounded-md p-[5px] text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg", className)}
      aria-label={done ? t(done) : label ?? t("copy")}
    >
      {done === "copied" ? <Check className="success-pop size-3.5 text-positive" data-copied /> : done ? <AlertTriangle className="size-3.5 text-negative" data-copy-failed /> : <Copy className="size-3.5" />}
    </button>
  );
}

export function Address({ value, href, head = 4, tail = 4, className }: { value: string; href?: string; head?: number; tail?: number; className?: string }) {
  const t = useTranslations("common");
  return (
    <span className={cn("inline-flex items-center gap-1 font-mono text-[13px]", className)} dir="ltr">
      <span title={value}>{shortAddress(value, head, tail)}</span>
      <CopyButton value={value} />
      {href && (
        <a href={href} target="_blank" rel="noopener noreferrer" className="hit rounded-md p-[5px] text-fg-subtle hover:bg-surface-2 hover:text-fg" aria-label={t("openExplorer")}>
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      )}
    </span>
  );
}

export function Stat({ label, value, sub, className }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-xs text-fg-muted">{label}</p>
      <div className="mt-1 font-display text-base sm:text-xl font-semibold tracking-tight tabular">
        {/* Re-keyed on change so a new value plays a short tick-in. */}
        <span key={typeof value === "string" || typeof value === "number" ? String(value) : undefined} className="value-tick inline-block max-w-full align-bottom [overflow-wrap:anywhere]">{value}</span>
      </div>
      {sub && <div className="mt-0.5 text-xs">{sub}</div>}
    </div>
  );
}

export function ChangePill({ value, locale }: { value: number | null | undefined; locale?: string }) {
  if (value == null || !Number.isFinite(value)) return <span className="text-fg-subtle">—</span>;
  const up = value >= 0;
  return (
    <span className={cn("whitespace-nowrap tabular font-medium", up ? "text-positive" : "text-negative")} dir="ltr">
      {up ? "▲" : "▼"} {new Intl.NumberFormat(locale ?? "en", { maximumFractionDigits: 2 }).format(Math.abs(value))}%
    </span>
  );
}
