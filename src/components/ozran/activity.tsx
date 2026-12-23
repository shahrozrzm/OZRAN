"use client";
import { useTranslations } from "next-intl";
import { ScrollText } from "lucide-react";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { TradesTable } from "@/components/market/trades-table";
import { useApi } from "@/lib/client/use-fetch";
import type { TokenTrade } from "@/lib/market/types";

export function HubActivity({ mint }: { mint: string | null }) {
  const t = useTranslations("ozrn");
  const { data, error, refresh } = useApi<{ pool: string | null; trades: TokenTrade[] }>(mint ? "/api/platform/ozrn/activity" : null, { refreshMs: 60_000 });
  if (!mint) return <EmptyState icon={<ScrollText className="size-5" />} title={t("activityPreTitle")} description={t("activityPre")} />;
  if (error && !data) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-56" />;
  if (!data.trades.length) return <EmptyState icon={<ScrollText className="size-5" />} title={t("noTrades")} />;
  return <div className="card overflow-hidden"><TradesTable trades={data.trades} /></div>;
}
