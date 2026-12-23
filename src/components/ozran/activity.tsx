"use client";
import { useLocale, useTranslations } from "next-intl";
import { useUsd } from "@/lib/client/use-usd";
import { ScrollText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, shortAddress, timeAgo } from "@/lib/utils";
import type { OzrnTrade } from "@/lib/ozrn";

export function HubActivity({ mint }: { mint: string | null }) {
  const t = useTranslations("ozrn");
  const tt = useTranslations("trade");
  const locale = useLocale();
  const usd = useUsd();
  const { data, error, refresh } = useApi<{ pool: string | null; trades: OzrnTrade[] }>(mint ? "/api/platform/ozrn/activity" : null, { refreshMs: 60_000 });
  if (!mint) return <EmptyState icon={<ScrollText className="size-5" />} title={t("activityPreTitle")} description={t("activityPre")} />;
  if (error && !data) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-56" />;
  if (!data.trades.length) return <EmptyState icon={<ScrollText className="size-5" />} title={t("noTrades")} />;
  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <thead className="border-b border-border text-xs text-fg-subtle"><tr>
            {(["type", "amount", "value", "wallet", "time", "tx"] as const).map((h) => <th key={h} className="px-4 py-3 text-start font-medium">{t(`table.${h}`)}</th>)}
          </tr></thead>
          <tbody>
            {data.trades.map((x, i) => (
              <tr key={`${x.signature}:${i}`} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5"><Badge tone={x.kind === "buy" ? "positive" : "negative"}>{tt(x.kind === "buy" ? "buyTab" : "sellTab")}</Badge></td>
                <td className="px-4 py-2.5 tabular" dir="ltr">{formatNumber(x.amount, locale, { compact: true })}</td>
                <td className="px-4 py-2.5 tabular" dir="ltr">{x.usd == null ? t("notAvailable") : usd(x.usd)}</td>
                <td className="px-4 py-2.5 font-mono text-xs"><a href={explorerUrl("address", x.wallet, "mainnet")} target="_blank" rel="noopener noreferrer" className="hover:text-accent" dir="ltr">{shortAddress(x.wallet)}</a></td>
                <td className="px-4 py-2.5 text-fg-muted">{timeAgo(x.time, locale)}</td>
                <td className="px-4 py-2.5 font-mono text-xs"><a href={explorerUrl("tx", x.signature, "mainnet")} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline" dir="ltr">{shortAddress(x.signature)}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-4 py-3 text-xs text-fg-subtle">{t("activitySource")}</p>
    </div>
  );
}
