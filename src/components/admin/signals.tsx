"use client";
import { useLocale, useTranslations } from "next-intl";
import { Radar, UserPlus } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { td, th } from "./shared";

type Data = {
  referrals: { userId: string; username: string | null; status: string; total: number; sameAsReferrer: number; largestGroup: number }[];
  signUps: { accounts: number; first: string; last: string; userIds: string[] }[];
};

/** Patterns that may be abuse, for a person to judge. Nothing here blocks or marks an account. */
export function AdminSignals() {
  const t = useTranslations("admin.signals");
  const a = useTranslations("admin");
  const locale = useLocale();
  const { data, error, refresh } = useApi<Data>("/api/admin/signals");
  if (error && !data) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-96" />;
  const user = (id: string, name?: string | null) => <Link href={`/app/admin?tab=users&q=${id}`} className="font-mono text-xs text-accent hover:underline" dir="ltr">{name ?? `…${id.slice(-8)}`}</Link>;
  const none = <p className="px-5 pb-5 text-sm text-fg-muted">{t("none")}</p>;
  return (
    <div className="grid grid-cols-1 gap-4" data-testid="admin-signals">
      <Notice tone="neutral">{t("note")}</Notice>
      <Card className="overflow-hidden">
        <CardHeader><CardTitle className="flex items-center gap-2"><Radar className="size-4" /> {t("referrals")}</CardTitle></CardHeader>
        <p className="px-5 pb-4 text-sm text-fg-muted">{t("referralsHint")}</p>
        {!data.referrals.length ? none : (
          <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-y border-border"><th className={th}>{t("referrer")}</th><th className={th}>{t("invited")}</th><th className={th}>{t("sameAsReferrer")}</th><th className={th}>{t("largestGroup")}</th></tr></thead>
            <tbody>{data.referrals.map((r) => <tr key={r.userId} className="border-b border-border last:border-0" data-testid="referral-signal"><td className={td}><span className="flex items-center gap-2">{user(r.userId, r.username)}{r.status !== "ACTIVE" && <Badge tone="warning">{a(`userStatus.${r.status}`)}</Badge>}</span></td><td className={td}>{r.total.toLocaleString(locale)}</td><td className={td}>{r.sameAsReferrer.toLocaleString(locale)}</td><td className={td}>{r.largestGroup.toLocaleString(locale)}</td></tr>)}</tbody>
          </table></div>
        )}
      </Card>
      <Card className="overflow-hidden">
        <CardHeader><CardTitle className="flex items-center gap-2"><UserPlus className="size-4" /> {t("signUps")}</CardTitle></CardHeader>
        <p className="px-5 pb-4 text-sm text-fg-muted">{t("signUpsHint")}</p>
        {!data.signUps.length ? none : (
          <ul className="divide-y divide-border border-t border-border">{data.signUps.map((s, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm"><span className="font-medium">{t("accounts", { n: s.accounts })}</span><span className="text-xs text-fg-subtle">{new Date(s.first).toLocaleDateString(locale)} – {new Date(s.last).toLocaleDateString(locale)}</span><span className="flex flex-wrap gap-3">{s.userIds.map((id) => <span key={id}>{user(id)}</span>)}</span></li>
          ))}</ul>
        )}
      </Card>
    </div>
  );
}
