"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Download, ExternalLink, History } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { TokenIcon } from "@/components/market/token-icon";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, formatUsd, fromBaseUnits, shortAddress, timeAgo } from "@/lib/utils";

type Item = { id: string; signature: string; wallet: string; inputMint: string; outputMint: string; inAmount: string; outAmount: string; usdValue: string | null; createdAt: string };
type Info = Record<string, { symbol: string; decimals: number | null; icon: string | null }>;

export function TradeHistory() {
  const t = useTranslations("trade");
  const locale = useLocale();
  const [page, setPage] = useState(1);
  const { data, error, loading, refresh } = useApi<{ items: Item[]; total: number; pageSize: number; tokens: Info }>(`/api/trade/history?page=${page}`);
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (loading && !data) return <Skeleton className="h-64" />;
  if (!data?.items.length) return <EmptyState icon={<History className="size-5" />} title={t("noHistory")} description={t("noHistoryDesc")} />;
  const amt = (mint: string, v: string) => { const i = data.tokens[mint]; return i?.decimals != null ? `${Number(fromBaseUnits(v, i.decimals)).toLocaleString(locale, { maximumFractionDigits: 6 })} ${i.symbol ?? shortAddress(mint, 4, 4)}` : `${v} ${t("baseUnits")} ${shortAddress(mint, 3, 3)}`; };
  const pages = Math.ceil(data.total / data.pageSize);
  return (
    <>
      <div className="mb-3 flex justify-end"><Button asChild variant="secondary" size="sm"><a href="/api/trade/history?format=csv"><Download /> {t("exportCsv")}</a></Button></div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="sr-only">{t("historyTitle")}</caption>
          <thead><tr className="border-b border-border text-xs text-fg-subtle"><th scope="col" className="px-4 py-3 text-start font-medium">{t("pair")}</th><th scope="col" className="px-4 py-3 text-end font-medium">{t("sold")}</th><th scope="col" className="px-4 py-3 text-end font-medium">{t("bought")}</th><th scope="col" className="px-4 py-3 text-end font-medium">{t("valueAtRecord")}</th><th scope="col" className="px-4 py-3 text-end font-medium">{t("time")}</th><th className="w-10" /></tr></thead>
          <tbody className="divide-y divide-border">
            {data.items.map((i) => (
              <tr key={i.id}>
                <td className="px-4 py-3"><span className="flex items-center gap-2"><TokenIcon src={data.tokens[i.inputMint]?.icon} symbol={data.tokens[i.inputMint]?.symbol ?? "?"} size={22} /><TokenIcon src={data.tokens[i.outputMint]?.icon} symbol={data.tokens[i.outputMint]?.symbol ?? "?"} size={22} className="-ms-3" />{data.tokens[i.inputMint]?.symbol ?? "?"} → {data.tokens[i.outputMint]?.symbol ?? "?"}</span></td>
                <td className="px-4 py-3 text-end tabular">{amt(i.inputMint, i.inAmount)}</td>
                <td className="px-4 py-3 text-end tabular">{amt(i.outputMint, i.outAmount)}</td>
                <td className="px-4 py-3 text-end tabular">{i.usdValue ? formatUsd(Number(i.usdValue), locale) : "—"}</td>
                <td className="px-4 py-3 text-end text-fg-muted">{timeAgo(i.createdAt, locale)}</td>
                <td className="px-2"><a href={explorerUrl("tx", i.signature, "mainnet")} target="_blank" rel="noreferrer" aria-label={t("view")} className="text-fg-subtle hover:text-accent"><ExternalLink className="size-4" /></a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {pages > 1 && <div className="mt-4 flex justify-center gap-2"><Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</Button><span className="px-2 py-1.5 text-sm text-fg-muted">{formatNumber(page, locale)} / {formatNumber(pages, locale)}</span><Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>›</Button></div>}
      <p className="mt-4 text-xs text-fg-subtle">{t("historyNote")}</p>
    </>
  );
}
