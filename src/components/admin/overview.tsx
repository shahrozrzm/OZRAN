"use client";
import { useLocale, useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Link } from "@/i18n/navigation";
import { useTxKind } from "@/components/transactions/tx-kind";
import { ErrorState, Skeleton, Stat } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { cn, formatNumber } from "@/lib/utils";
import { lamportsToSol, th, td, type AdminTabProps } from "./shared";

type Overview = {
  users: { total: number; new7d: number; activeSessions: number; restricted: number };
  projects: { pending: number; approved: number };
  tokens: Record<string, number>;
  transactions7d: { kind: string; status: string; count: number }[];
  feeRevenue: { network: string; lamports: string; count: number }[] | null;
  attention: { openTickets: number; openReports: number; openAlerts: number; criticalAlerts: number };
  security: { failedLogins7d: number };
};

export function AdminOverview({ permissions }: AdminTabProps) {
  const t = useTranslations("admin");
  const locale = useLocale();
  const kind = useTxKind();
  const tk = useTranslations("tokens.txStatus");
  const { data, error, refresh } = useApi<Overview>("/api/admin/overview", { refreshMs: 60_000 });
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-64" />;
  const n = (v: number) => formatNumber(v, locale);
  const todo = [
    { k: "projects", tab: "projects", perm: "admin.projects.view", n: data.projects.pending, urgent: false },
    { k: "reported", tab: "reported", perm: "admin.projects.view", n: data.attention.openReports, urgent: false },
    { k: "tickets", tab: "support", perm: "admin.users.view", n: data.attention.openTickets, urgent: false },
    { k: "alerts", tab: "ops", perm: "admin.audit.view", n: data.attention.openAlerts, urgent: data.attention.criticalAlerts > 0 },
  ].filter((x) => permissions.includes(x.perm));
  return (
    <div className="grid gap-5">
      {!!todo.length && (
        <Card data-testid="admin-todo">
          <CardHeader><CardTitle>{t("ov.todo")}</CardTitle></CardHeader>
          <CardContent>
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{todo.map((x) => (
              <li key={x.k}><Link href={`/app/admin?tab=${x.tab}`} className={cn("flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm transition-colors hover:bg-surface-2", x.urgent ? "border-negative/50" : x.n ? "border-warning/40" : "border-border")}>
                <span className="text-fg-muted">{t(`ov.todoItems.${x.k as "projects"}`)}</span><span className={cn("font-display text-lg font-semibold tabular", x.urgent ? "text-negative" : x.n ? "text-warning" : "text-fg-subtle")}>{n(x.n)}</span>
              </Link></li>
            ))}</ul>
          </CardContent>
        </Card>
      )}
      <div className="grid gap-4 grid-cols-2 xl:grid-cols-4">
        <Card className="p-5"><Stat label={t("ov.users")} value={n(data.users.total)} sub={t("ov.new7d", { n: n(data.users.new7d) })} /></Card>
        <Card className="p-5"><Stat label={t("ov.sessions")} value={n(data.users.activeSessions)} sub={t("ov.restricted", { n: n(data.users.restricted) })} /></Card>
        <Card className="p-5"><Stat label={t("ov.pending")} value={n(data.projects.pending)} sub={t("ov.approved", { n: n(data.projects.approved) })} /></Card>
        <Card className="p-5"><Stat label={t("ov.tokens")} value={n((data.tokens.mainnet ?? 0) + (data.tokens.devnet ?? 0))} sub={`Mainnet ${n(data.tokens.mainnet ?? 0)} · Devnet ${n(data.tokens.devnet ?? 0)}`} /></Card>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t("ov.tx7d")}</CardTitle></CardHeader>
          {!data.transactions7d.length ? <CardContent><p className="text-sm text-fg-muted">{t("none")}</p></CardContent> : (
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border"><th className={th}>{t("ov.kind")}</th><th className={th}>{t("ov.status")}</th><th className={`${th} text-end`}>{t("ov.count")}</th></tr></thead>
              <tbody>{data.transactions7d.map((r) => <tr key={r.kind + r.status} className="border-b border-border/60 last:border-0"><td className={td}>{kind(r.kind)}</td><td className={td}><Badge tone={r.status === "CONFIRMED" ? "positive" : r.status === "FAILED" ? "negative" : "warning"}>{tk.has(r.status as "FAILED") ? tk(r.status as "FAILED") : r.status}</Badge></td><td className={`${td} text-end tabular`}>{n(r.count)}</td></tr>)}</tbody></table></div>
          )}
        </Card>
        <Card>
          <CardHeader><CardTitle>{t("ov.feeRevenue")}</CardTitle></CardHeader>
          <CardContent className="grid gap-3">
            {data.feeRevenue == null ? <p className="text-sm text-fg-muted">{t("ov.feeHidden")}</p> : !data.feeRevenue.length ? <p className="text-sm text-fg-muted">{t("ov.noFees")}</p> :
              data.feeRevenue.map((f) => <div key={f.network} className="flex justify-between text-sm"><span className="capitalize text-fg-muted">{f.network}</span><span className="tabular"><bdi dir="ltr">{formatNumber(lamportsToSol(f.lamports), locale, { maxFrac: 6 })} SOL</bdi> · {t("ov.payments", { n: n(f.count) })}</span></div>)}
            <p className="text-[11px] leading-relaxed text-fg-subtle">{t("ov.feeNote")}</p>
            <div className="mt-2 flex justify-between border-t border-border pt-3 text-sm"><span className="text-fg-muted">{t("ov.failedLogins")}</span><span className="tabular">{n(data.security.failedLogins7d)}</span></div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
