"use client";
import { useLocale, useTranslations } from "next-intl";
import { CalendarClock, ExternalLink } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Notice, Progress, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber } from "@/lib/utils";

type Item = {
  project: { id: string; slug: string; name: string; tokenSymbol: string; network: "devnet" | "mainnet" };
  sale: string; tokenMint: string;
  terms: { tgeBps: number; cliffSeconds: number; vestingSeconds: number };
  totalEntitled: string; totalClaimed: string;
  view: { state: "pending" | "vesting" | "fullyUnlocked" | "cancelled"; unlockedNow: string; lockedNow: string; unlockedPct: number; next30d: string; tgeAt: number | null; cliffEndsAt: number | null; fullyUnlockedAt: number | null };
};
const TONE = { pending: "neutral", vesting: "accent", fullyUnlocked: "positive", cancelled: "negative" } as const;

/** Unlock schedules of OZRAN launchpad sales, read from the sale accounts on the chain. Amounts are in base units. */
export function UnlockTracker() {
  const t = useTranslations("unlocks");
  const locale = useLocale();
  const { data, error, refresh } = useApi<{ now: number; items: Item[] }>("/api/launchpad/unlocks", { refreshMs: 120_000 });
  const days = (s: number) => formatNumber(Math.round(s / 86_400), locale);
  const date = (ts: number | null) => (ts ? new Date(ts * 1000).toLocaleDateString(locale) : "—");
  const amt = (v: string) => formatNumber(Number(v), locale, { compact: true });
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-64" />;
  return (
    <div className="grid gap-4" data-testid="unlocks">
      <Notice tone="neutral">{t("note")}</Notice>
      {!data.items.length ? <EmptyState icon={<CalendarClock className="size-5" />} title={t("none")} description={t("noneDesc")} /> : data.items.map((x) => (
        <Card key={x.sale} className="grid gap-3 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/app/launchpad/${x.project.id}`} className="font-display text-lg font-semibold hover:text-accent">{x.project.name}</Link>
            <span className="text-sm text-fg-muted"><bdi dir="ltr">${x.project.tokenSymbol}</bdi></span>
            <Badge tone={TONE[x.view.state]}>{t(`state.${x.view.state}`)}</Badge>
            {x.project.network === "devnet" && <Badge tone="signal">Devnet</Badge>}
            <a href={explorerUrl("address", x.sale, x.project.network)} target="_blank" rel="noopener noreferrer" className="ms-auto inline-flex items-center gap-1 text-xs text-fg-muted hover:text-accent">{t("saleAccount")} <ExternalLink className="size-3" /></a>
          </div>
          <p className="text-sm text-fg-muted">{t("terms", { tge: x.terms.tgeBps / 100, cliff: days(x.terms.cliffSeconds), vesting: days(x.terms.vestingSeconds) })}</p>
          {x.view.state !== "pending" && x.view.state !== "cancelled" && (
            <>
              <Progress value={x.view.unlockedPct} />
              <dl className="grid gap-2 text-sm sm:grid-cols-4">
                <div><dt className="text-xs text-fg-subtle">{t("unlocked")}</dt><dd className="tabular">{formatNumber(x.view.unlockedPct, locale, { maxFrac: 2 })}% · {amt(x.view.unlockedNow)}</dd></div>
                <div><dt className="text-xs text-fg-subtle">{t("locked")}</dt><dd className="tabular">{amt(x.view.lockedNow)}</dd></div>
                <div><dt className="text-xs text-fg-subtle">{t("next30d")}</dt><dd className="tabular" data-testid="unlocks-next30">{amt(x.view.next30d)}</dd></div>
                <div><dt className="text-xs text-fg-subtle">{t("fullyAt")}</dt><dd>{date(x.view.fullyUnlockedAt)}</dd></div>
              </dl>
              <p className="text-xs text-fg-subtle">{t("dates", { tge: date(x.view.tgeAt), cliff: date(x.view.cliffEndsAt) })}</p>
            </>
          )}
          {x.view.state === "pending" && <p className="text-xs text-fg-subtle">{t("pendingNote")}</p>}
        </Card>
      ))}
    </div>
  );
}
