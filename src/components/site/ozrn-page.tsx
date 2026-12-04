"use client";
import { useLocale, useTranslations } from "next-intl";
import { ArrowUpRight, BadgeCheck, CheckCircle2, Circle, Infinity as InfinityIcon, LineChart, Lock, ScanSearch, ShieldAlert, Snowflake, TrendingUp } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Address, ChangePill, CopyButton, Notice, Skeleton, Stat } from "@/components/ui/misc";
import { Reveal } from "@/components/landing/sections";
import { TelegramIcon, XIcon } from "@/components/brand/social-links";
import { LogoMark } from "@/components/brand/logo";
import { useApi } from "@/lib/client/use-fetch";
import { SOCIAL } from "@/lib/roadmap";
import { OZRN_MINT, OZRN_SUPPLY, pumpFunUrl } from "@/lib/ozrn";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, formatUsd } from "@/lib/utils";
import type { MarketToken } from "@/lib/market/types";

const FACTS = [
  { key: "supply", icon: InfinityIcon },
  { key: "noMint", icon: Lock },
  { key: "noFreeze", icon: Snowflake },
  { key: "curve", icon: TrendingUp },
  { key: "graduation", icon: LineChart },
] as const;

export function OzrnPage() {
  const t = useTranslations("ozrn");
  const locale = useLocale();
  const live = !!OZRN_MINT;
  const steps = [
    { key: "page", done: true },
    { key: "launch", done: live },
    { key: "mint", done: live },
    { key: "data", done: live },
  ];

  return (
    <div className="mx-auto max-w-6xl px-5 pb-20 pt-28">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-border bg-surface p-6 sm:p-10">
        <div className="pointer-events-none absolute -end-24 -top-24 size-96 rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--accent)_18%,transparent),transparent_65%)]" />
        <div className="relative grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={live ? "positive" : "warning"} data-testid="ozrn-status">{live ? t("statusLive") : t("statusPre")}</Badge>
              <Badge tone="neutral">{t("onPump")}</Badge>
            </div>
            <h1 className="mt-5 font-display text-5xl font-semibold tracking-tight sm:text-6xl"><bdi dir="ltr" className="text-metal">$OZRN</bdi></h1>
            <p className="mt-2 font-display text-xl text-fg">{t("tagline")}</p>
            <p className="mt-4 max-w-2xl leading-relaxed text-fg-muted">{t("intro")}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              {live ? (
                <Button variant="metal" size="lg" asChild><a href={pumpFunUrl(OZRN_MINT!)} target="_blank" rel="noopener noreferrer">{t("viewOnPump")} <ArrowUpRight /></a></Button>
              ) : (
                <Button variant="metal" size="lg" asChild><a href={SOCIAL.x} target="_blank" rel="noopener noreferrer"><XIcon className="size-4" /> {t("followX")}</a></Button>
              )}
              <Button variant="secondary" size="lg" asChild><a href={SOCIAL.telegram} target="_blank" rel="noopener noreferrer"><TelegramIcon className="size-4" /> {t("joinTelegram")}</a></Button>
            </div>
          </div>
          <div className="mx-auto flex size-40 items-center justify-center rounded-[2rem] border border-border bg-surface-2 shadow-[0_0_60px_-20px_var(--metal-glow)] sm:size-48">
            <LogoMark className="size-20 sm:size-24" />
          </div>
        </div>
      </section>

      {/* Official mint (only once announced) */}
      <Reveal>
        <Card className="mt-6">
          <CardContent className="pt-5">
            <p className="text-xs font-medium uppercase tracking-wider text-fg-subtle">{t("mintTitle")}</p>
            {live ? (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <Address value={OZRN_MINT!} head={10} tail={10} href={explorerUrl("token", OZRN_MINT!, "mainnet")} className="text-base" />
                <CopyButton value={OZRN_MINT!} label={t("copyMint")} />
                <Badge tone="positive"><BadgeCheck className="size-3.5" /> {t("official")}</Badge>
              </div>
            ) : (
              <p className="mt-2 text-fg-muted" data-testid="ozrn-no-mint">{t("mintPending")}</p>
            )}
          </CardContent>
        </Card>
      </Reveal>

      {live && <LiveStats mint={OZRN_MINT!} locale={locale} />}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        {/* How the launch works */}
        <Reveal>
          <Card className="h-full">
            <CardContent className="pt-6">
              <h2 className="font-display text-2xl font-semibold">{t("howTitle")}</h2>
              <p className="mt-2 text-sm text-fg-muted">{t("howIntro")}</p>
              <ul className="mt-5 grid gap-4">
                {FACTS.map(({ key, icon: Icon }) => (
                  <li key={key} className="flex gap-3">
                    <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-2 text-accent"><Icon className="size-4" /></span>
                    <span>
                      <span className="block font-medium">{t(`facts.${key}.h`, { supply: formatNumber(OZRN_SUPPLY, locale) })}</span>
                      <span className="text-sm leading-relaxed text-fg-muted">{t(`facts.${key}.body`)}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-5 flex items-start gap-2 text-xs text-fg-subtle"><ScanSearch className="mt-0.5 size-3.5 shrink-0" /> {t("verifyYourself")}</p>
            </CardContent>
          </Card>
        </Reveal>

        {/* Status */}
        <Reveal delay={0.05}>
          <Card className="h-full">
            <CardContent className="pt-6">
              <h2 className="font-display text-2xl font-semibold">{t("statusTitle")}</h2>
              <ol className="mt-5 grid gap-1">
                {steps.map((s, i) => (
                  <li key={s.key} className="relative flex gap-3 pb-5 last:pb-0">
                    {i < steps.length - 1 && <span className="absolute start-[11px] top-7 h-[calc(100%-1.5rem)] w-px bg-border" />}
                    {s.done ? <CheckCircle2 className="size-6 shrink-0 text-positive" /> : <Circle className="size-6 shrink-0 text-fg-subtle" />}
                    <span>
                      <span className="block font-medium">{t(`steps.${s.key}.h`)}</span>
                      <span className="text-sm text-fg-muted">{s.done ? t("done") : t("notYet")} · {t(`steps.${s.key}.body`)}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <h3 className="mt-6 font-display text-lg font-semibold">{t("utilityTitle")}</h3>
              <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t("utility")}</p>
            </CardContent>
          </Card>
        </Reveal>
      </div>

      {/* Safety */}
      <Reveal>
        <section className="mt-6">
          <Notice tone="warning" icon={<ShieldAlert />} title={t("safetyTitle")}>
            <ul className="mt-1 grid list-disc gap-1.5 ps-5">
              {(["fakes", "noPresale", "noDm", "risk"] as const).map((k) => <li key={k}>{t(`safety.${k}`)}</li>)}
            </ul>
          </Notice>
          <p className="mt-4 text-xs leading-relaxed text-fg-subtle">{t("disclaimer")}</p>
        </section>
      </Reveal>
    </div>
  );
}

function LiveStats({ mint, locale }: { mint: string; locale: string }) {
  const t = useTranslations("ozrn");
  const { data, loading } = useApi<{ token: MarketToken }>(`/api/market/token/${mint}`, { refreshMs: 30_000 });
  const k = data?.token;
  return (
    <Card className="mt-6">
      <CardContent className="pt-5">
        {loading && !k ? <Skeleton className="h-20" /> : !k ? <p className="text-sm text-fg-muted">{t("noData")}</p> : (
          <>
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-5">
              <Stat label={t("stats.price")} value={formatUsd(k.priceUsd, locale)} sub={<ChangePill value={k.change24h} locale={locale} />} />
              <Stat label={t("stats.marketCap")} value={formatUsd(k.marketCap ?? k.fdv, locale, { compact: true })} />
              <Stat label={t("stats.liquidity")} value={formatUsd(k.liquidity, locale, { compact: true })} />
              <Stat label={t("stats.volume")} value={formatUsd(k.volume24h, locale, { compact: true })} />
              <Stat label={t("stats.holders")} value={formatNumber(k.holders, locale)} />
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" asChild><Link href={`/app/market/${mint}`}><LineChart /> {t("openMarket")}</Link></Button>
              <Button variant="secondary" size="sm" asChild><Link href={`/app/scanner/token?address=${mint}&network=mainnet`}><ScanSearch /> {t("scan")}</Link></Button>
            </div>
            <p className="mt-3 text-[11px] text-fg-subtle">{t("dataSource")}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
