"use client";
import { useLocale, useTranslations } from "next-intl";
import { Info, UserRound } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Address, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { useNetwork } from "@/components/providers/network-provider";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, shortAddress } from "@/lib/utils";
import type { Signal } from "@/lib/launchpad/reputation";
import { PhaseBadge, lamportsToSol, type CurveView, type LockView } from "./shared";

type ProfileRes = {
  wallet: string; history: "none" | "limited" | "established"; signals: Signal[]; firstSeen: number | null; gaps: string[];
  curves: CurveView[]; projects: { slug: string; name: string; symbol: string }[]; locks: LockView[];
};
const TONE = { positive: "positive", neutral: "neutral", caution: "warning", negative: "negative" } as const;

/** Creator history from on-chain and platform records. No numeric score: each fact names its source. */
export function CreatorProfile({ wallet }: { wallet: string }) {
  const t = useTranslations("curves.creator");
  const locale = useLocale();
  const { network } = useNetwork();
  const { data, error, loading, refresh } = useApi<ProfileRes>(`/api/launchpad/creators/${wallet}?network=${network}`);
  if (error) return <ErrorState error={error} message={error.message} onRetry={refresh} />;
  if (loading && !data) return <Skeleton className="h-80" />;
  if (!data) return null;
  return (
    <div className="grid gap-5" data-testid="creator-profile">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-4 p-5">
          <span className="grid size-12 place-items-center rounded-2xl bg-surface-3"><UserRound className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-sm" dir="ltr"><Address value={wallet} href={explorerUrl("address", wallet, network)} head={8} tail={8} /></p>
            <p className="text-xs text-fg-muted">{data.firstSeen ? t("firstSeen", { date: new Date(data.firstSeen * 1000).toLocaleDateString(locale) }) : t("neverSeen")}</p>
          </div>
          <Badge tone={data.history === "established" ? "positive" : data.history === "limited" ? "signal" : "neutral"} data-testid="creator-history">{t(`history.${data.history}`)}</Badge>
        </CardContent>
      </Card>
      <Notice tone="signal" icon={<Info className="size-4" />}>{t("noScore")}</Notice>
      <Card>
        <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{t("signalsTitle")}</CardTitle><CardDescription>{t("signalsDesc")}</CardDescription></CardHeader>
        <CardContent>
          <ul className="grid gap-2 sm:grid-cols-2" data-testid="creator-signals">
            {data.signals.map((s) => (
              <li key={s.key} className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm">
                <span>{t(`signals.${s.key}`)}</span>
                <span className="flex items-center gap-2">
                  <Badge tone={TONE[s.tone]}>{typeof s.value === "number" && s.key === "creatorSold" ? `${s.value}%` : String(s.value)}</Badge>
                  <span className="text-[10px] text-fg-subtle">{t(`source.${s.source}`)}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-fg-subtle">{t("gaps")}: {data.gaps.map((g) => t(`gap.${g}`)).join(" · ")}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{t("launches")}</CardTitle></CardHeader>
        <CardContent>
          {!data.curves.length ? <p className="text-sm text-fg-muted">{t("noLaunches")}</p> : (
            <ul className="grid gap-2">
              {data.curves.map((c) => (
                <li key={c.address}>
                  <Link href={`/app/launchpad/curves/${c.address}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3 text-sm hover:border-border-strong">
                    <span className="min-w-0 flex-1 truncate">{c.tokenName ?? shortAddress(c.mint)} <span className="text-fg-subtle">{c.tokenSymbol}</span></span>
                    <span className="text-xs tabular text-fg-muted">{formatNumber(lamportsToSol(c.volumeSol), locale, { maxFrac: 3 })} SOL</span>
                    <PhaseBadge phase={c.phase} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {!!data.projects.length && (
            <p className="mt-3 text-xs text-fg-muted">{t("listedProjects")}: {data.projects.map((p, i) => <span key={p.slug}>{i > 0 && ", "}<Link className="underline" href={`/app/launchpad/${p.slug}`}>{p.name}</Link></span>)}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
