"use client";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { motion, useInView, animate } from "motion/react";
import { Coins, Rocket, ScanSearch, ArrowLeftRight, Landmark, PieChart, ShieldCheck, Eye, KeyRound, Check, ChevronDown, Send, ArrowUpRight, ShieldAlert } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { ROADMAP, ROADMAP_HIGHLIGHTS, SOCIAL } from "@/lib/roadmap";
import { STATUS_META } from "@/components/roadmap/status";
import { cn } from "@/lib/utils";
import { DURATION, EASE_STANDARD, RISE_PX } from "@/lib/motion";

export function Reveal({ children, delay = 0, className, as }: { children: React.ReactNode; delay?: number; className?: string; as?: "li" }) {
  const M = as === "li" ? motion.li : motion.div;
  return (
    <M data-no-reveal className={className} initial={{ opacity: 0, y: RISE_PX * 2 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: DURATION.slow + 0.1, delay, ease: EASE_STANDARD }}>
      {children}
    </M>
  );
}

function SectionTitle({ eyebrow, title, body, center }: { eyebrow: string; title: string; body?: string; center?: boolean }) {
  return (
    <Reveal className={cn("mb-12 max-w-2xl", center && "mx-auto text-center")}>
      <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.2em] text-accent">{eyebrow}</p>
      <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-[2.6rem] sm:leading-[1.08]">{title}</h2>
      {body && <p className="mt-4 text-[17px] leading-relaxed text-fg-muted">{body}</p>}
    </Reveal>
  );
}

export function Intro() {
  const t = useTranslations("landing");
  const pillars = [
    { k: "nonCustodial", icon: KeyRound },
    { k: "verified", icon: ShieldCheck },
    { k: "transparent", icon: Eye },
  ];
  return (
    <section className="border-t border-border py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <SectionTitle eyebrow={t("introEyebrow")} title={t("introTitle")} body={t("introBody")} />
        <div className="grid gap-4 md:grid-cols-3">
          {pillars.map((p, i) => (
            <Reveal key={p.k} delay={i * 0.08}>
              <div className="card h-full p-6">
                <p.icon className="size-5 text-accent" />
                <p className="mt-4 font-display text-lg font-semibold">{t(`pillars.${p.k}.title`)}</p>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t(`pillars.${p.k}.body`)}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Features() {
  const t = useTranslations("landing");
  const items = [
    { k: "creator", icon: Coins, href: "/app/create" },
    { k: "launchpad", icon: Rocket, href: "/app/launchpad" },
    { k: "scanner", icon: ScanSearch, href: "/app/scanner/token" },
    { k: "trading", icon: ArrowLeftRight, href: "/app/trade" },
    { k: "vaults", icon: Landmark, href: "/app/vaults" },
    { k: "portfolio", icon: PieChart, href: "/app/portfolio" },
  ];
  return (
    <section className="py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <SectionTitle eyebrow={t("featuresEyebrow")} title={t("featuresTitle")} />
        <div className="grid gap-px overflow-hidden rounded-3xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {items.map((it, i) => (
            <Reveal key={it.k} delay={i * 0.05} className="bg-bg">
              <Link href={it.href} className="group relative block h-full overflow-hidden p-7 transition-colors hover:bg-surface">
                <div className="pointer-events-none absolute -end-16 -top-16 size-48 rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--accent)_12%,transparent),transparent_70%)] opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
                <div className="flex size-11 items-center justify-center rounded-2xl border border-border bg-surface-2 transition-transform duration-300 group-hover:-translate-y-0.5">
                  <it.icon className="size-5 text-accent" />
                </div>
                <p className="mt-6 flex items-center gap-2 font-display text-lg font-semibold">
                  {t(`features.${it.k}.title`)}
                  <ArrowUpRight className="size-4 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100 rtl:-scale-x-100" />
                </p>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t(`features.${it.k}.body`)}</p>
              </Link>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* --- Interface previews: they show the shape of the UI with example labels, never market data. --- */
function PreviewFrame({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="card relative overflow-hidden p-5">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex gap-1.5"><span className="size-2.5 rounded-full bg-surface-3" /><span className="size-2.5 rounded-full bg-surface-3" /><span className="size-2.5 rounded-full bg-surface-3" /></div>
        <Badge>{label}</Badge>
      </div>
      {children}
    </div>
  );
}

const Field = ({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) => (
  <div className={cn("rounded-xl border border-border bg-surface-2/50 p-3", className)}>
    <p className="text-[11px] text-fg-subtle">{label}</p>
    <p className="mt-1 truncate text-sm font-medium" dir="ltr">{value}</p>
  </div>
);

function Toggle({ on }: { on: boolean }) {
  return <span className={cn("relative inline-flex h-4 w-7 shrink-0 rounded-full transition-colors", on ? "bg-accent" : "bg-surface-3")}><span className={cn("absolute top-0.5 size-3 rounded-full bg-white transition-all", on ? "end-0.5" : "start-0.5")} /></span>;
}

function CreatorPreview() {
  const c = useTranslations("creator");
  const tk = useTranslations("tokens");
  const steps = ["1", "2", "3", "4", "5", "6"];
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2" dir="ltr">
        {steps.map((s, i) => (
          <div key={s} className="flex flex-1 items-center gap-2">
            <span className={cn("flex size-7 items-center justify-center rounded-full border text-xs", i < 2 ? "border-accent bg-accent text-accent-fg" : i === 2 ? "border-accent text-accent" : "border-border text-fg-subtle")}>{i < 2 ? <Check className="size-3.5" /> : s}</span>
            {i < steps.length - 1 && <span className={cn("h-px flex-1", i < 2 ? "bg-accent" : "bg-border")} />}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={c("name")} value={c("namePh")} />
        <Field label={c("symbol")} value="MYTKN" />
        <Field label={c("decimals")} value="9" />
        <Field label={c("supply")} value="1,000,000,000" />
      </div>
      <div className="space-y-2 rounded-xl border border-border p-3 text-sm">
        {[tk("mintAuthority"), tk("freezeAuthority")].map((l) => (
          <div key={l} className="flex items-center justify-between gap-3"><span className="text-fg-muted">{tk("revoke")} · {l}</span><Toggle on /></div>
        ))}
      </div>
      <div className="flex h-10 items-center justify-center rounded-xl bg-metal text-sm font-semibold text-accent-fg">{c("create")}</div>
    </div>
  );
}

function LaunchPreview() {
  const lp = useTranslations("launchpad");
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-metal font-display text-sm font-bold text-accent-fg">MP</span>
        <div className="min-w-0"><p className="truncate font-medium">My Project</p><p className="text-xs text-fg-subtle"><bdi dir="ltr">$MYTKN</bdi> · {lp("models.FIXED_PRICE")}</p></div>
        <Badge tone="positive" className="ms-auto">{lp("sale.phase.live")}</Badge>
      </div>
      <div>
        <div className="mb-1.5 flex justify-between text-xs text-fg-muted"><span>{lp("sale.raised")}</span><span>{lp("sale.softCap")} ▸</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-3"><motion.div className="h-full rounded-full bg-metal" initial={{ width: "8%" }} whileInView={{ width: "62%" }} transition={{ duration: 1.6, ease: "easeOut" }} viewport={{ once: true }} /></div>
      </div>
      <div className="grid grid-cols-4 gap-2 text-center" dir="ltr">
        {[["02", "D"], ["14", "H"], ["36", "M"], ["09", "S"]].map(([v, u]) => (<div key={u} className="rounded-xl border border-border bg-surface-2/50 py-2"><span className="block font-display text-base font-semibold tabular">{v}</span><span className="block text-[10px] text-fg-subtle">{u}</span></div>))}
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        {[lp("mintAuthority"), lp("freezeAuthority")].map((l) => <div key={l} className="flex items-center justify-between rounded-xl border border-border px-3 py-2"><span className="text-fg-muted">{l}</span><span className="text-positive">{lp("revoked")}</span></div>)}
      </div>
    </div>
  );
}

function ScannerPreview() {
  const m = useTranslations("market.detail");
  const c = useTranslations("creator");
  const tk = useTranslations("tokens");
  const sc = useTranslations("scanner.token");
  const rows = [
    { l: m("mintAuthority"), v: m("revoked"), tone: "positive" as const },
    { l: m("freezeAuthority"), v: m("revoked"), tone: "positive" as const },
    { l: tk("metadata"), v: c("mutable"), tone: "warning" as const },
    { l: sc("holders"), v: "Top 10", tone: "neutral" as const },
  ];
  return (
    <div className="space-y-2.5">
      <div className="flex h-10 items-center gap-2 rounded-xl border border-border bg-surface-2/50 px-3 text-xs text-fg-subtle"><ScanSearch className="size-4 text-accent" /> {c("mintAddress")}…</div>
      {rows.map((r) => (
        <div key={r.l} className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5 text-sm"><span className="text-fg-muted">{r.l}</span><Badge tone={r.tone}>{r.v}</Badge></div>
      ))}
    </div>
  );
}

function VaultPreview() {
  const v = useTranslations("vaults");
  const rows = [
    { what: "Payroll · 12 SOL", n: 2, state: v("execute") },
    { what: "Grant · 500 USDC", n: 1, state: v("approve") },
    { what: "Ops · 3 SOL", n: 0, state: v("approve") },
  ];
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between rounded-xl border border-border bg-surface-2/50 px-3 py-2.5 text-sm"><span className="font-medium">{v("squads")}</span><span className="text-xs text-fg-muted">{v("threshold")}: <span dir="ltr">{v("thresholdOf", { m: 2, n: 3 })}</span></span></div>
      {rows.map((r) => (
        <div key={r.what} className="flex items-center gap-3 rounded-xl border border-border px-3 py-3">
          <span className="flex -space-x-2 rtl:space-x-reverse">{[0, 1, 2].map((j) => <span key={j} className={cn("size-6 rounded-full border-2 border-surface", j < r.n ? "bg-accent" : "bg-surface-3")} />)}</span>
          <span className="min-w-0 truncate text-sm" dir="ltr">{r.what}</span>
          <span className={cn("ms-auto shrink-0 rounded-full border px-2 py-0.5 text-[11px]", r.n >= 2 ? "border-positive/40 text-positive" : "border-border text-fg-muted")}>{r.state}</span>
        </div>
      ))}
    </div>
  );
}

function TradePreview() {
  const t = useTranslations("trade");
  const chip = (sym: string, cls: string) => <span className="flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-sm font-medium"><span className={cn("size-4 rounded-full", cls)} />{sym}</span>;
  return (
    <div className="space-y-2">
      <div className="rounded-xl border border-border bg-surface-2/50 p-3">
        <p className="text-[11px] text-fg-subtle">{t("youPay")}</p>
        <div className="mt-2 flex items-center justify-between" dir="ltr"><span className="font-display text-xl font-semibold tabular">1.00</span>{chip("SOL", "bg-[linear-gradient(135deg,#9945ff,#14f195)]")}</div>
      </div>
      <div className="rounded-xl border border-border bg-surface-2/50 p-3">
        <p className="text-[11px] text-fg-subtle">{t("youReceive")}</p>
        <div className="mt-2 flex items-center justify-between" dir="ltr"><span className="font-display text-xl font-semibold text-fg-muted">USDC</span>{chip("USDC", "bg-[#2775ca]")}</div>
      </div>
      <div className="space-y-1.5 rounded-xl border border-border p-3 text-xs text-fg-muted">
        <div className="flex justify-between"><span>{t("route")}</span><span className="text-fg" dir="ltr">Jupiter</span></div>
        <div className="flex justify-between"><span>{t("slippage")}</span><span className="text-fg" dir="ltr">0.5%</span></div>
      </div>
    </div>
  );
}

export function Showcases() {
  const t = useTranslations("landing");
  const items = [
    { k: "creator", preview: <CreatorPreview />, href: "/app/create" },
    { k: "launchpad", preview: <LaunchPreview />, href: "/app/launchpad" },
    { k: "scanner", preview: <ScannerPreview />, href: "/app/scanner/token" },
    { k: "vaults", preview: <VaultPreview />, href: "/app/vaults" },
    { k: "trading", preview: <TradePreview />, href: "/app/trade" },
  ];
  return (
    <section className="border-t border-border py-12">
      <div className="mx-auto max-w-7xl space-y-24 px-5 py-12 sm:px-8">
        {items.map((it, i) => (
          <div key={it.k} className={cn("grid grid-cols-1 items-center gap-10 lg:grid-cols-2 lg:gap-20", i % 2 && "lg:[&>*:first-child]:order-2")}>
            <Reveal>
              <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.2em] text-accent">{t(`showcase.${it.k}.eyebrow`)}</p>
              <h3 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{t(`showcase.${it.k}.title`)}</h3>
              <p className="mt-4 text-[17px] leading-relaxed text-fg-muted">{t(`showcase.${it.k}.body`)}</p>
              <ul className="mt-6 space-y-2.5">
                {(t.raw(`showcase.${it.k}.points`) as string[]).map((p) => (
                  <li key={p} className="flex items-start gap-2.5 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-accent" />{p}</li>
                ))}
              </ul>
              <Button variant="secondary" className="mt-8" asChild><Link href={it.href}>{t(`showcase.${it.k}.eyebrow`)} <ArrowUpRight className="rtl:-scale-x-100" /></Link></Button>
            </Reveal>
            <Reveal delay={0.1}>
              <motion.div whileHover={{ y: -4 }} transition={{ type: "spring", stiffness: 300, damping: 24 }}>
                <PreviewFrame label={t("previewExample")}>{it.preview}</PreviewFrame>
              </motion.div>
            </Reveal>
          </div>
        ))}
      </div>
    </section>
  );
}

function Counter({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const locale = useLocale();
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (!inView) return;
    const c = animate(0, value, { duration: 1.4, ease: "easeOut", onUpdate: (v) => setDisplay(Math.round(v)) });
    return () => c.stop();
  }, [inView, value]);
  return <span ref={ref}>{new Intl.NumberFormat(locale).format(display)}</span>;
}

export function Stats() {
  const t = useTranslations("landing");
  const { data } = useApi<{ users: number; tokens: number; projects: number; vaults: number }>("/api/platform/stats");
  const keys = ["users", "tokens", "projects", "vaults"] as const;
  return (
    <section className="border-t border-border py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <SectionTitle eyebrow={t("statsEyebrow")} title={t("statsTitle")} body={t("statsNote")} />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {keys.map((k, i) => (
            <Reveal key={k} delay={i * 0.06}>
              <div className="card p-6">
                <p className="font-display text-4xl font-semibold tracking-tight tabular">{data ? <Counter value={data[k]} /> : "—"}</p>
                <p className="mt-2 text-sm text-fg-muted">{t(`stats.${k}`)}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

export function RoadmapTimeline() {
  const t = useTranslations("roadmap");
  const items = ROADMAP_HIGHLIGHTS.map((k) => ROADMAP.find((i) => i.key === k)!);
  return (
    <ol className="relative space-y-4 border-s border-border ps-8" data-testid="roadmap-highlights">
      {items.map((s, i) => {
        const { icon: Icon, tone } = STATUS_META[s.status];
        return (
          <Reveal key={s.key} delay={i * 0.05} as="li" className="relative">
            <span className={cn("absolute -start-[45px] top-4 flex size-7 items-center justify-center rounded-full border bg-bg", s.status === "completed" ? "border-positive text-positive" : s.status === "blocked" ? "border-negative text-negative" : "border-border text-fg-subtle")}>
              <Icon className="size-3.5" aria-hidden />
            </span>
            <Link href={`/roadmap#${s.key}`} className="card block p-5 transition-colors hover:border-accent/50">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display font-semibold">{t(`items.${s.key}.title`)}</p>
                <Badge tone={tone} className="whitespace-normal">{t(`status.${s.status}`)}</Badge>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t(`items.${s.key}.description`)}</p>
            </Link>
          </Reveal>
        );
      })}
    </ol>
  );
}

export function RoadmapSection() {
  const t = useTranslations("landing");
  const n = useTranslations("nav");
  return (
    <section className="border-t border-border py-24">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 sm:px-8 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <SectionTitle eyebrow={t("roadmapEyebrow")} title={t("roadmapTitle")} />
          <Button variant="secondary" asChild><Link href="/roadmap">{n("roadmap")} <ArrowUpRight className="rtl:-scale-x-100" /></Link></Button>
        </div>
        <RoadmapTimeline />
      </div>
    </section>
  );
}

export function FaqList() {
  const t = useTranslations("faq");
  const keys = Object.keys(t.raw("items") as Record<string, unknown>);
  const [open, setOpen] = useState<string | null>(keys[0]);
  return (
    <div className="divide-y divide-border rounded-2xl border border-border">
      {keys.map((k) => (
        <div key={k}>
          <button className="flex w-full items-center justify-between gap-4 px-5 py-4 text-start font-medium" onClick={() => setOpen(open === k ? null : k)} aria-expanded={open === k}>
            {t(`items.${k}.q`)}
            <ChevronDown className={cn("size-4 shrink-0 text-fg-subtle transition-transform", open === k && "rotate-180")} />
          </button>
          <motion.div initial={false} animate={{ height: open === k ? "auto" : 0, opacity: open === k ? 1 : 0 }} className="overflow-hidden">
            <p className="px-5 pb-5 text-sm leading-relaxed text-fg-muted">{t(`items.${k}.a`)}</p>
          </motion.div>
        </div>
      ))}
    </div>
  );
}

export function FaqSection() {
  const t = useTranslations("landing");
  return (
    <section className="border-t border-border py-24">
      <div className="mx-auto max-w-3xl px-5 sm:px-8">
        <SectionTitle eyebrow={t("faqEyebrow")} title={t("faqTitle")} center />
        <FaqList />
      </div>
    </section>
  );
}

export function Community() {
  const t = useTranslations("landing");
  return (
    <section className="py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Reveal>
          <div className="relative overflow-hidden rounded-[28px] border border-border bg-surface p-10 sm:p-16">
            <div className="absolute inset-0 grid-bg opacity-60" />
            <div className="absolute -end-24 -top-24 size-96 rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--accent)_18%,transparent),transparent_65%)]" />
            <div className="relative max-w-xl">
              <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{t("communityTitle")}</h2>
              <p className="mt-3 text-fg-muted">{t("communityBody")}</p>
              <div className="mt-8 grid gap-3 sm:flex sm:flex-wrap">
                <Button size="lg" asChild><a href={SOCIAL.x} target="_blank" rel="noopener noreferrer">
                  <svg viewBox="0 0 24 24" className="size-4 fill-current" aria-hidden><path d="M18.9 2H22l-7.6 8.7L23.3 22h-7l-5.5-7.2L4.5 22H1.4l8.1-9.3L1 2h7.2l5 6.6L18.9 2Zm-1.2 18h1.7L7.4 3.9H5.6L17.7 20Z" /></svg>
                  {t("followX")}</a></Button>
                <Button size="lg" variant="secondary" asChild><a href={SOCIAL.telegram} target="_blank" rel="noopener noreferrer"><Send /> {t("joinTelegram")}</a></Button>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/**
 * $OZRN near the top of the home page: many visitors come from Telegram and X for it. The state comes from the
 * configured mint, never assumed; before launch it says that every token with this name is a fake.
 */
export function OzrnTeaser({ mint }: { mint: string | null }) {
  const t = useTranslations("ozrn");
  return (
    <section className="py-12" data-testid="ozrn-home">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <Reveal className="grid gap-6 rounded-[24px] border border-border bg-surface p-6 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-center">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-3"><bdi dir="ltr" className="text-metal font-display text-3xl font-semibold">$OZRN</bdi><Badge tone={mint ? "signal" : "warning"} className="px-3 py-1 text-xs">{t(mint ? "statusPublished" : "statusPre")}</Badge></p>
            {mint ? (
              <div className="mt-4 text-sm"><p className="text-fg-subtle">{t("mintTitle")}</p>
                <p dir="ltr" className="mt-1.5 flex max-w-xl items-center gap-1 rounded-xl border border-border bg-surface-2/60 py-2 pe-2 ps-3"><span className="min-w-0 flex-1 select-all break-all font-mono text-[13px]" data-testid="home-mint">{mint}</span><CopyButton value={mint} /></p></div>
            ) : <p className="mt-4 flex max-w-2xl items-start gap-2.5 text-sm leading-relaxed text-fg-muted"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden /> {t("mintPending")}</p>}
          </div>
          <div className="grid gap-3 sm:flex sm:flex-wrap">
            <Button size="lg" asChild><Link href="/ozran" data-testid="ozrn-teaser">{t("officialPage")} <ArrowUpRight className="rtl:-scale-x-100" /></Link></Button>
            <Button size="lg" variant="secondary" asChild><a href={SOCIAL.telegram} target="_blank" rel="noopener noreferrer"><Send /> {t("joinTelegram")}</a></Button>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
