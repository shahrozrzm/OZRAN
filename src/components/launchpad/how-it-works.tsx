"use client";
import { useLocale, useTranslations } from "next-intl";
import { motion } from "motion/react";
import { ClipboardList, FileCheck2, Lock, Coins } from "lucide-react";
import { formatNumber } from "@/lib/utils";

const STEPS = [
  { k: "submit", icon: ClipboardList },
  { k: "review", icon: FileCheck2 },
  { k: "sale", icon: Lock },
  { k: "settle", icon: Coins },
] as const;

/** The launchpad lifecycle in four steps, so first-time visitors know what happens to their SOL. */
export function LaunchpadHowItWorks() {
  const t = useTranslations("launchpad.how");
  const locale = useLocale();
  return (
    <section className="mt-10" data-testid="launchpad-how">
      <h2 className="font-display text-lg font-semibold">{t("title")}</h2>
      <ol className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {STEPS.map((s, i) => (
          <motion.li key={s.k} initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.07 }} className="card relative p-5">
            <div className="flex items-center justify-between">
              <span className="flex size-10 items-center justify-center rounded-xl border border-border bg-surface-2"><s.icon className="size-4.5 text-accent" /></span>
              <span className="font-display text-3xl font-semibold text-fg-subtle/40 tabular">{formatNumber(i + 1, locale)}</span>
            </div>
            <p className="mt-4 font-medium">{t(`steps.${s.k}.title`)}</p>
            <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{t(`steps.${s.k}.body`)}</p>
          </motion.li>
        ))}
      </ol>
    </section>
  );
}
