"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { BarSeries } from "@/components/charts/simple-charts";
import { useApi } from "@/lib/client/use-fetch";
import { formatNumber } from "@/lib/utils";
import { CsvButton, lamportsToSol } from "./shared";

const KINDS = ["signups", "tokens", "transactions", "trades", "projects", "fees"] as const;

export function AdminReports() {
  const t = useTranslations("admin");
  const locale = useLocale();
  const [kind, setKind] = useState<(typeof KINDS)[number]>("signups");
  const [days, setDays] = useState("30");
  const [network, setNetwork] = useState("mainnet");
  const query = `/api/admin/reports?kind=${kind}&days=${days}${kind === "fees" ? `&network=${network}` : ""}`;
  const { data, error, refresh } = useApi<{ unit: "count" | "lamports"; series: { day: string; value: string }[] }>(query);
  const series = data?.series.map((s) => ({ label: new Date(`${s.day}T00:00:00Z`).toLocaleDateString(locale, { month: "short", day: "numeric", timeZone: "UTC" }), value: data.unit === "lamports" ? lamportsToSol(s.value) : Number(s.value) })) ?? [];
  const total = series.reduce((a, b) => a + b.value, 0);
  const fmt = (v: number) => data?.unit === "lamports" ? `${formatNumber(v, locale, { maxFrac: 4 })} SOL` : formatNumber(v, locale);
  return (
    <Card>
      <CardHeader className="flex-wrap gap-3">
        <div><CardTitle>{t(`reports.kinds.${kind}`)}</CardTitle><p className="mt-1 text-xs text-fg-subtle">{t(`reports.desc.${kind}`)}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label={t("reports.kind")} className="w-44" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>{KINDS.map((k) => <option key={k} value={k}>{t(`reports.kinds.${k}`)}</option>)}</Select>
          {kind === "fees" && <Select aria-label={t("revenue.network")} className="w-56" value={network} onChange={(e) => setNetwork(e.target.value)} data-testid="report-network"><option value="mainnet">{t("revenue.mainnet")}</option><option value="devnet">{t("revenue.devnet")}</option></Select>}
          <Select aria-label={t("reports.range")} className="w-32" value={days} onChange={(e) => setDays(e.target.value)}>{["7", "30", "90", "365"].map((d) => <option key={d} value={d}>{t("reports.days", { n: d })}</option>)}</Select>
          <CsvButton href={`${query}&format=csv`} />
        </div>
      </CardHeader>
      <CardContent>
        {error ? <ErrorState message={error.message} onRetry={refresh} /> : !data ? <Skeleton className="h-48" /> : (
          <>
            <p className="mb-4 font-display text-2xl font-semibold tabular">{fmt(total)} <span className="text-sm font-normal text-fg-muted">{t("reports.total", { n: days })}</span></p>
            <BarSeries data={series} height={200} format={fmt} />
            <table className="sr-only"><caption>{t(`reports.kinds.${kind}`)}</caption><thead><tr><th>{t("reports.day")}</th><th>{t("reports.value")}</th></tr></thead><tbody>{series.map((s, i) => <tr key={i}><td>{s.label}</td><td>{fmt(s.value)}</td></tr>)}</tbody></table>
          </>
        )}
      </CardContent>
    </Card>
  );
}
