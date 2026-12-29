"use client";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { pumpUrl, type OzrnState } from "@/lib/ozrn";

export function PumpButton({ mint, variant = "secondary", className }: { mint: string; variant?: "metal" | "secondary"; className?: string }) {
  const t = useTranslations("ozrn.pump");
  return <Button variant={variant} size="lg" className={className} asChild><a href={pumpUrl(mint)} target="_blank" rel="noopener noreferrer" data-testid="pump-link">{t("open")} <ExternalLink /></a></Button>;
}

const STEPS = ["place", "address", "trade"] as const;
const FACTS = ["reserve", "fees", "service"] as const;

/** Before launch. Neither the place nor the date is decided, so none is named as the plan. */
export function HubPlan() {
  const t = useTranslations("ozrn.plan");
  const locale = useLocale();
  return (
    <ol className="grid gap-4 sm:grid-cols-3" data-testid="hub-plan">
      {STEPS.map((s, i) => (
        <li key={s} className="card p-5"><span aria-hidden className="grid size-8 place-items-center rounded-full border border-border bg-surface-2 text-sm font-semibold text-accent">{new Intl.NumberFormat(locale).format(i + 1)}</span>
          <h3 className="mt-3 font-display font-semibold">{t(`steps.${s}.h`)}</h3><p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{t(`steps.${s}.body`)}</p></li>
      ))}
    </ol>
  );
}

/** Only for a token that was created on pump.fun: the state of its curve, read from Mainnet. */
export function HubPump({ mint, pump, waiting }: { mint: string; pump: OzrnState["pump"]; waiting: boolean }) {
  const t = useTranslations("ozrn.pump");
  const locale = useLocale();
  const pct = pump?.soldPct;
  return (
    <div className="grid grid-cols-1 gap-4" data-testid="hub-pump">
      <Card><CardContent>
        {waiting ? <Skeleton className="h-24" /> : !pump ? (
          <div className="flex flex-wrap items-center justify-between gap-5"><p className="text-sm text-fg-muted">{t("unread")}</p><PumpButton mint={mint} /></div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-5">
            <div className="min-w-0 flex-1 basis-64">
              <p className="flex flex-wrap items-baseline justify-between gap-2 text-sm"><span className="font-medium">{t(pump.complete ? "completeTitle" : "sold")}</span>
                {pct != null && <span className="tabular font-display text-lg font-semibold" data-testid="pump-sold">{new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(pct / 100)}</span>}</p>
              {pct != null && <div role="progressbar" aria-label={t("sold")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} /></div>}
              <p className="mt-3 text-sm leading-relaxed text-fg-muted">{t(pump.complete ? "completeNote" : "soldNote")}</p>
            </div>
            <PumpButton mint={mint} />
          </div>
        )}
        <p className="mt-4 border-t border-border pt-3 text-xs text-fg-subtle">{t("compare")}</p>
      </CardContent></Card>
      <ul className="grid list-disc gap-1.5 ps-5 text-sm leading-relaxed text-fg-muted">{FACTS.map((f) => <li key={f}>{t(`facts.${f}`)}</li>)}</ul>
    </div>
  );
}
