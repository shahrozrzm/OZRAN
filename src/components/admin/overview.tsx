"use client";
import { useLocale, useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, Skeleton, Stat } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { formatNumber } from "@/lib/utils";
import { lamportsToSol, th, td } from "./shared";

type Overview = {
  users: { total: number; new7d: number; activeSessions: number; restricted: number };
  projects: { pending: number; approved: number };
  tokens: Record<string, number>;
  transactions7d: { kind: string; status: string; count: number }[];
  feeRevenue: { network: string; lamports: string; count: number }[] | null;
  security: { failedLogins7d: number };
};

export function AdminOverview() {
  const t = useTranslations("admin");
  const locale = useLocale();
  const { data, error, refresh } = useApi<Overview>("/api/admin/overview", { refreshMs: 60_000 });
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-64" />;
  const n = (v: number) => formatNumber(v, locale);
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5"><Stat label={t("ov.users")} value={n(data.users.total)} sub={t("ov.new7d", { n: data.users.new7d })} /></Card>
        <Card className="p-5"><Stat label={t("ov.sessions")} value={n(data.users.activeSessions)} sub={t("ov.restricted", { n: data.users.restricted })} /></Card>
        <Card className="p-5"><Stat label={t("ov.pending")} value={n(data.projects.pending)} sub={t("ov.approved", { n: data.projects.approved })} /></Card>
        <Card className="p-5"><Stat label={t("ov.tokens")} value={n((data.tokens.mainnet ?? 0) + (data.tokens.devnet ?? 0))} sub={`Mainnet ${data.tokens.mainnet ?? 0} · Devnet ${data.tokens.devnet ?? 0}`} /></Card>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t("ov.tx7d")}</CardTitle></CardHeader>
          {!data.transactions7d.length ? <CardContent><p className="text-sm text-fg-muted">{t("none")}</p></CardContent> : (
            <table className="w-full text-sm"><thead><tr className="border-b border-border"><th className={th}>{t("ov.kind")}</th><th className={th}>{t("ov.status")}</th><th className={`${th} text-end`}>{t("ov.count")}</th></tr></thead>
              <tbody>{data.transactions7d.map((r) => <tr key={r.kind + r.status} className="border-b border-border/60 last:border-0"><td className={td}>{r.kind}</td><td className={td}>{r.status}</td><td className={`${td} text-end tabular`}>{n(r.count)}</td></tr>)}</tbody></table>
          )}
        </Card>
        <Card>
          <CardHeader><CardTitle>{t("ov.feeRevenue")}</CardTitle></CardHeader>
          <CardContent className="grid gap-3">
            {data.feeRevenue == null ? <p className="text-sm text-fg-muted">{t("ov.feeHidden")}</p> : !data.feeRevenue.length ? <p className="text-sm text-fg-muted">{t("ov.noFees")}</p> :
              data.feeRevenue.map((f) => <div key={f.network} className="flex justify-between text-sm"><span className="capitalize text-fg-muted">{f.network}</span><span className="tabular">{formatNumber(lamportsToSol(f.lamports), locale, { maxFrac: 6 })} SOL · {t("ov.payments", { n: f.count })}</span></div>)}
            <p className="text-[11px] leading-relaxed text-fg-subtle">{t("ov.feeNote")}</p>
            <div className="mt-2 flex justify-between border-t border-border pt-3 text-sm"><span className="text-fg-muted">{t("ov.failedLogins")}</span><span className="tabular">{n(data.security.failedLogins7d)}</span></div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
