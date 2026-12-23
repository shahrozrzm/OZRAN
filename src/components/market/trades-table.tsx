"use client";
import { useLocale, useTranslations } from "next-intl";
import { ScrollText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { useUsd } from "@/lib/client/use-usd";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, shortAddress, timeAgo } from "@/lib/utils";
import type { TokenTrade } from "@/lib/market/types";

export function TradesTable({ trades }: { trades: TokenTrade[] }) {
  const t = useTranslations("ozrn");
  const tt = useTranslations("trade");
  const locale = useLocale();
  const usd = useUsd();
  return (
    <>
      <div className="max-h-[26rem] overflow-auto scrollbar-thin" tabIndex={0} role="region" aria-label={tt("terminal.recentTrades")}>
        <table className="w-full min-w-[34rem] text-sm" data-testid="trades-table">
          <thead className="sticky top-0 z-10 border-b border-border bg-surface text-xs text-fg-subtle"><tr>
            {(["type", "amount", "value", "wallet", "time", "tx"] as const).map((h) => <th key={h} scope="col" className="px-4 py-3 text-start font-medium">{t(`table.${h}`)}</th>)}
          </tr></thead>
          <tbody>
            {trades.map((x, i) => (
              <tr key={`${x.signature}:${i}`} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5"><Badge tone={x.kind === "buy" ? "positive" : "negative"}>{tt(x.kind === "buy" ? "buyTab" : "sellTab")}</Badge></td>
                <td className="px-4 py-2.5 tabular" dir="ltr">{formatNumber(x.amount, locale, { compact: true })}</td>
                <td className="px-4 py-2.5 tabular" dir="ltr">{x.usd == null ? t("notAvailable") : usd(x.usd)}</td>
                <td className="px-4 py-2.5 font-mono text-xs"><a href={explorerUrl("address", x.wallet, "mainnet")} target="_blank" rel="noopener noreferrer" className="hover:text-accent" dir="ltr">{shortAddress(x.wallet)}</a></td>
                <td className="whitespace-nowrap px-4 py-2.5 text-fg-muted">{timeAgo(x.time, locale)}</td>
                <td className="px-4 py-2.5 font-mono text-xs"><a href={explorerUrl("tx", x.signature, "mainnet")} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline" dir="ltr">{shortAddress(x.signature)}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-4 py-3 text-xs text-fg-subtle">{t("activitySource")}</p>
    </>
  );
}

/** Latest trades of any Mainnet token, with its own loading, empty and error states. */
export function RecentTrades({ mint }: { mint: string }) {
  const t = useTranslations("ozrn");
  const { data, error, refresh } = useApi<{ pool: string | null; trades: TokenTrade[] }>(`/api/market/trades/${mint}`, { refreshMs: 60_000 });
  if (error && !data) return <ErrorState className="m-4" message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="m-4 h-64" />;
  if (!data.trades.length) return <EmptyState className="m-4" icon={<ScrollText className="size-5" />} title={t("noTrades")} />;
  return <TradesTable trades={data.trades} />;
}
