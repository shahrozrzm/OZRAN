"use client";
import { useLocale, useTranslations } from "next-intl";
import { motion } from "motion/react";
import { Plus, ShieldCheck, Sparkles } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { AnimatedNumber, LiveDot } from "@/components/ui/live";
import { useApi } from "@/lib/client/use-fetch";
import { formatNumber } from "@/lib/utils";

type Row = { phase: string; totalRaised: string; score: number | null; contributors: number };

/** Launchpad header: what OZRAN does differently, and live numbers read from the chain (Devnet while Mainnet is off). */
export function LaunchpadHero() {
  const t = useTranslations("saleRoom.hero");
  const locale = useLocale();
  const { data } = useApi<{ items: Row[] }>("/api/launchpad/sales?network=devnet", { refreshMs: 60_000 });
  const items = data?.items ?? [];
  const scored = items.filter((r) => r.score !== null);
  const stats = [
    { label: t("sales"), value: items.length, fmt: (v: number) => formatNumber(Math.round(v), locale), live: items.some((r) => r.phase === "live") },
    { label: t("raised"), value: items.reduce((a, r) => a + Number(r.totalRaised), 0) / 1e9, fmt: (v: number) => `${formatNumber(v, locale, { maxFrac: 2 })} SOL` },
    { label: t("contributors"), value: items.reduce((a, r) => a + r.contributors, 0), fmt: (v: number) => formatNumber(Math.round(v), locale) },
    { label: t("avgScore"), value: scored.length ? scored.reduce((a, r) => a + (r.score ?? 0), 0) / scored.length : 0, fmt: (v: number) => `${formatNumber(Math.round(v), locale)}/${formatNumber(100, locale)}` },
  ];
  return (
    <section className="lp-hero rounded-[1.5rem] border border-border bg-surface/60 p-6 backdrop-blur md:p-8" data-testid="launchpad-hero">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="grid gap-6 lg:grid-cols-[1.3fr_1fr] lg:items-center">
        <div className="grid gap-4">
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-xs font-medium text-accent"><Sparkles className="size-3.5" />{t("badge")}</span>
          <h2 className="font-display text-2xl font-semibold leading-tight md:text-3xl">{t("title")}</h2>
          <p className="max-w-xl text-sm leading-relaxed text-fg-muted">{t("body")}</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="metal"><Link href="/app/launchpad/verify"><ShieldCheck /> {t("verify")}</Link></Button>
            <Button asChild variant="secondary"><Link href="/app/launchpad/new"><Plus /> {t("submit")}</Link></Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {stats.map((s, i) => (
            <motion.div key={s.label} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.15 + i * 0.07 }}
              className="rounded-2xl border border-border bg-surface-2/90 p-4 backdrop-blur">
              <p className="flex items-center gap-1.5 text-xs text-fg-muted">{s.live && <LiveDot />}{s.label}</p>
              <p className="mt-1 font-display text-xl font-semibold">{data ? <AnimatedNumber value={s.value} format={s.fmt} /> : "—"}</p>
            </motion.div>
          ))}
          <p className="col-span-2 text-[11px] text-fg-subtle">{t("statsNote")}</p>
        </div>
      </motion.div>
    </section>
  );
}
