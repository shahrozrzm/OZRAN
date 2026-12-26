"use client";
import { useLocale, useTranslations } from "next-intl";
import { Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CopyButton, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { AnimatedNumber } from "@/components/ui/live";
import { formatNumber } from "@/lib/utils";
import { useApi } from "@/lib/client/use-fetch";

/** Invite link and sign-up counts. Tracking only: no rewards exist, and the page says so. */
export function Referrals() {
  const t = useTranslations("referrals");
  const locale = useLocale();
  const r = useApi<{ code: string; total: number; last30: number; recent: string[] }>("/api/me/referrals");
  if (r.error) return <ErrorState message={r.error.message} onRetry={r.refresh} />;
  if (!r.data) return <Skeleton className="h-48" />;
  const link = `${typeof window === "undefined" ? "" : window.location.origin}/?ref=${r.data.code}`;
  return (
    <div className="grid gap-5" data-testid="referrals">
      <Notice tone="neutral">{t("noRewards")}</Notice>
      <Card>
        <CardHeader className="flex-col gap-1"><CardTitle className="flex items-center gap-2 text-base"><Users className="size-4" aria-hidden /> {t("linkTitle")}</CardTitle><CardDescription>{t("linkDesc")}</CardDescription></CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2"><code className="min-w-0 flex-1 break-all text-sm" dir="ltr" data-testid="ref-link">{link}</code><CopyButton value={link} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-border p-3"><p className="text-xs text-fg-muted">{t("total")}</p><AnimatedNumber value={r.data.total} format={(v) => formatNumber(Math.round(v), locale)} className="mt-1 block font-display text-2xl font-semibold tabular" /></div>
            <div className="rounded-xl border border-border p-3"><p className="text-xs text-fg-muted">{t("last30")}</p><AnimatedNumber value={r.data.last30} format={(v) => formatNumber(Math.round(v), locale)} className="mt-1 block font-display text-2xl font-semibold tabular" /></div>
          </div>
          {!!r.data.recent.length && <ul className="grid gap-1 text-xs text-fg-muted">{r.data.recent.map((d, i) => <li key={i}>{t("signedUp", { date: new Date(d).toLocaleDateString(locale, { dateStyle: "medium" }) })}</li>)}</ul>}
          <p className="text-xs text-fg-subtle">{t("privacy")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
