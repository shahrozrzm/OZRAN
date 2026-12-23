"use client";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDown, Clock3, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Address } from "@/components/ui/misc";
import { LogoMark } from "@/components/brand/logo";
import { TelegramIcon, XIcon } from "@/components/brand/social-links";
import { OFFICIAL_LINKS } from "@/lib/site-content";
import type { HubProgress } from "@/lib/token-hub";
import { explorerUrl } from "@/lib/solana/constants";

export function HubHero({ mint, open, progress }: { mint: string | null; /** A short note by the team; plain text. */ progress: HubProgress | null; /** The server confirmed every launch check. */ open: boolean }) {
  const t = useTranslations("ozrn");
  const o = useTranslations("official");
  const locale = useLocale();
  return (
    <header id="overview" className="hub-hero relative isolate overflow-hidden rounded-[2rem] border border-border bg-surface">
      <div aria-hidden className="hub-beams absolute inset-0 -z-10" />
      <div className="grid items-center gap-10 p-6 sm:p-10 lg:grid-cols-[1.25fr_1fr] lg:p-14">
        <div>
          <p className="flex flex-wrap items-center gap-2">
            <Badge tone={open ? "positive" : "warning"} className="px-3 py-1 text-xs" data-testid="ozrn-status">{!open && <Clock3 />}{open ? t("statusLive") : mint ? t("statusPublished") : t("statusPre")}</Badge>
            {!mint && <Badge className="px-3 py-1 text-xs">{t("comingSoon")}</Badge>}
          </p>
          <h1 className="mt-6 font-display text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
            <bdi dir="ltr" lang="en" className="text-metal">OZRAN</bdi><span className="mt-2 block text-2xl text-fg sm:text-4xl">{t("tagline")}</span>
          </h1>
          <p className="mt-5 max-w-xl leading-relaxed text-fg-muted">{mint ? t("introLive") : t("intro")}</p>
          {progress && (
            <div className="mt-5 max-w-xl rounded-xl border border-border bg-surface-2/60 p-4 text-sm" data-testid="hub-progress">
              <p className="flex flex-wrap items-center gap-2"><span className="text-fg-subtle">{t("progressTitle")}</span><Badge tone={progress.stage === "completed" ? "positive" : progress.stage === "inProgress" ? "signal" : "neutral"}>{o(`stage.${progress.stage}`)}</Badge>
                <time dateTime={progress.at} className="ms-auto text-xs text-fg-subtle">{new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(progress.at))}</time></p>
              <p className="mt-2 leading-relaxed [overflow-wrap:anywhere]" dir="auto">{progress.note}</p>
            </div>
          )}
          <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-3 text-sm">
            <div><dt className="text-xs text-fg-subtle">{t("symbol")}</dt><dd className="mt-0.5 font-mono font-medium" dir="ltr">$OZRN</dd></div>
            <div><dt className="text-xs text-fg-subtle">{t("network")}</dt><dd className="mt-0.5 font-medium">{mint ? "Solana Mainnet" : t("networkPlanned")}</dd></div>
            <div><dt className="text-xs text-fg-subtle">{t("mintTitle")}</dt><dd className="mt-0.5">{mint
              ? <Address value={mint} head={6} tail={6} href={explorerUrl("token", mint, "mainnet")} />
              : <span className="font-medium" data-testid="ozrn-no-mint">{t("notPublished")}</span>}</dd></div>
          </dl>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button variant="metal" size="lg" asChild><a href="#trade">{open ? t("goTrade") : t("goStatus")} <ArrowDown /></a></Button>
            <Button variant="secondary" size="lg" asChild><a href={OFFICIAL_LINKS.x} target="_blank" rel="noopener noreferrer"><XIcon className="size-4" /> {t("followX")}</a></Button>
            <Button variant="secondary" size="lg" asChild><a href={OFFICIAL_LINKS.telegram} target="_blank" rel="noopener noreferrer"><TelegramIcon className="size-4" /> {t("joinTelegram")}</a></Button>
          </div>
        </div>
        <div aria-hidden className="hub-emblem relative mx-auto grid aspect-square w-52 place-items-center sm:w-72 lg:w-80">
          <span className="hub-ring hub-ring-1" /><span className="hub-ring hub-ring-2" /><span className="hub-ring hub-ring-3" />
          <span className="grid size-28 place-items-center rounded-[2rem] border border-border bg-surface-2 shadow-[0_0_80px_-16px_var(--metal-glow)] sm:size-36"><LogoMark className="size-16 sm:size-20" /></span>
        </div>
      </div>
      {!mint && (
        <p className="flex items-start gap-2.5 border-t border-border bg-warning/8 px-6 py-3.5 text-sm text-fg sm:px-10 lg:px-14"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden /> {t("mintPending")}</p>
      )}
    </header>
  );
}
