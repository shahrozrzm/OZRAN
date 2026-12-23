"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink, Landmark, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ErrorState, Notice, Skeleton, Stat } from "@/components/ui/misc";
import { OfficialWallets } from "@/components/transparency/official-wallets";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, shortAddress } from "@/lib/utils";
import { CsvButton, Pager, lamportsToSol, td, th, type AdminTabProps } from "./shared";
import { FinancePanel, type Finance, type Source } from "./finance";
import { PERIODS, type Period } from "@/lib/finance/ledger";

type Receipt = { id: string; number: number; network: "devnet" | "mainnet"; feeKey: string; payerWallet: string; treasury: string; lamports: string; signature: string; paidAt: string; description: string };
type Data = {
  network: "devnet" | "mainnet"; items: Receipt[]; total: number; page: number; pageSize: number; totalLamports: string;
  monthly: { month: string; lamports: string; count: number }[];
  treasuries: { address: string; lamports: string | null; current: boolean }[];
  currentFee: { lamports: string; treasury: string | null; configured: boolean };
  bySource: Source[]; finance: Finance;
};

export function AdminRevenue({ permissions }: AdminTabProps) {
  const t = useTranslations("admin.revenue");
  const locale = useLocale();
  const [network, setNetwork] = useState<"mainnet" | "devnet">("mainnet");
  const [page, setPage] = useState(1);
  const [period, setPeriod] = useState<Period>("all");
  const { data, error, refresh } = useApi<Data>(`/api/admin/revenue?network=${network}&page=${page}&period=${period}`);
  const sol = (l: string | null) => (l == null ? "—" : `${formatNumber(lamportsToSol(l), locale, { maxFrac: 6 })} SOL`);
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-xl border border-border p-1" role="group" aria-label={t("network")}>
          {(["mainnet", "devnet"] as const).map((n) => (
            <button key={n} onClick={() => { setNetwork(n); setPage(1); }} aria-pressed={n === network} className={`rounded-lg px-3 py-1.5 text-sm ${n === network ? "bg-surface-3 text-fg" : "text-fg-muted"}`}>{n === "mainnet" ? t("mainnet") : t("devnet")}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-xl border border-border p-1" role="group" aria-label={t("period")} data-testid="revenue-period">
            {PERIODS.map((p) => <button key={p} onClick={() => { setPeriod(p); setPage(1); }} aria-pressed={p === period} className={`rounded-lg px-2.5 py-1.5 text-xs ${p === period ? "bg-surface-3 text-fg" : "text-fg-muted"}`}>{t(`periods.${p}`)}</button>)}
          </div>
          <CsvButton href={`/api/admin/revenue?network=${network}&format=csv&period=${period}`} />
        </div>
      </div>
      <Notice tone={network === "mainnet" ? "neutral" : "warning"} icon={<ShieldCheck />}>{network === "mainnet" ? t("noteMainnet") : t("noteDevnet")}</Notice>

      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Card><CardContent className="pt-5"><Stat label={t("total")} value={<span data-testid="revenue-total">{sol(data.totalLamports)}</span>} sub={t("receipts", { n: data.total })} /></CardContent></Card>
            <Card><CardContent className="pt-5"><Stat label={t("currentFee")} value={data.currentFee.configured ? sol(data.currentFee.lamports) : t("notCharged")} sub={t("perToken")} /></CardContent></Card>
            <Card><CardContent className="pt-5"><Stat label={t("thisMonth")} value={sol(data.monthly.find((m) => m.month === new Date().toISOString().slice(0, 7))?.lamports ?? "0")} /></CardContent></Card>
          </div>

          <FinancePanel period={period} finance={data.finance} bySource={data.bySource} totalLamports={data.totalLamports} canManage={permissions.includes("admin.fees.manage")} onChange={refresh} />

          <Card>
            <CardHeader><div><CardTitle className="flex items-center gap-2"><Landmark className="size-4" /> {t("treasury")}</CardTitle><CardDescription className="mt-1">{t("treasuryDesc")}</CardDescription></div></CardHeader>
            <CardContent className="grid gap-2">
              {!data.treasuries.length ? <p className="text-sm text-warning">{t("noTreasury")}</p> : data.treasuries.map((x) => (
                <div key={x.address} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
                  <a href={explorerUrl("address", x.address, network)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-mono text-xs hover:text-accent" dir="ltr">{shortAddress(x.address, 8, 8)} <ExternalLink className="size-3" /></a>
                  <span className="flex items-center gap-2">{x.current && <Badge tone="positive">{t("current")}</Badge>}<span className="tabular">{sol(x.lamports)}</span></span>
                </div>
              ))}
              <p className="text-[11px] text-fg-subtle">{t("balanceNote")}</p>
            </CardContent>
          </Card>

          {data.monthly.length > 0 && (
            <Card>
              <CardHeader><CardTitle>{t("monthly")}</CardTitle></CardHeader>
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead><tr className="border-b border-border"><th className={th}>{t("month")}</th><th className={th}>{t("count")}</th><th className={`${th} text-end`}>{t("amount")}</th></tr></thead>
                <tbody>{data.monthly.map((m) => <tr key={m.month} className="border-b border-border/60 last:border-0"><td className={`${td} tabular`}>{m.month}</td><td className={`${td} tabular`}>{formatNumber(m.count, locale)}</td><td className={`${td} text-end tabular`}>{sol(m.lamports)}</td></tr>)}</tbody>
              </table></div>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>{t("ledger")}</CardTitle></CardHeader>
            {!data.items.length ? <CardContent><p className="text-sm text-fg-muted">{t("empty")}</p></CardContent> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead><tr className="border-b border-border"><th className={th}>#</th><th className={th}>{t("date")}</th><th className={th}>{t("service")}</th><th className={th}>{t("payer")}</th><th className={`${th} text-end`}>{t("amount")}</th><th className={th}>{t("tx")}</th></tr></thead>
                  <tbody>
                    {data.items.map((r) => (
                      <tr key={r.id} className="border-b border-border/60 last:border-0">
                        <td className={`${td} tabular text-fg-muted`}>{r.number}</td>
                        <td className={`${td} whitespace-nowrap text-xs`}>{new Date(r.paidAt).toLocaleString(locale)}</td>
                        <td className={`${td} max-w-[260px] truncate`} title={r.description}>{r.description}</td>
                        <td className={`${td} font-mono text-xs`} dir="ltr">{shortAddress(r.payerWallet, 4, 4)}</td>
                        <td className={`${td} text-end tabular`}>{sol(r.lamports)}</td>
                        <td className={td}><a href={explorerUrl("tx", r.signature, r.network)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-xs hover:text-accent" dir="ltr">{r.signature.slice(0, 8)}… <ExternalLink className="size-3" /></a></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
          </Card>
          <OfficialWallets />
        </>
      )}
    </div>
  );
}
