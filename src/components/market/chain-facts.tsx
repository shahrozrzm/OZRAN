"use client";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink, History } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Address, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import type { MarketToken } from "@/lib/market/types";
import type { OzrnOnChain } from "@/lib/ozrn";
import { explorerUrl, TOKEN_2022_PROGRAM_ID } from "@/lib/solana/constants";
import { formatNumber, fromBaseUnits, safeHref } from "@/lib/utils";

/** Names of the companies the market figures come from. */
export const PROVIDER_NAMES: Partial<Record<MarketToken["source"], string>> = { jupiter: "Jupiter", coingecko: "CoinGecko", dexscreener: "DexScreener", geckoterminal: "GeckoTerminal", birdeye: "Birdeye" };

/**
 * The token as Solana has it, apart from the third-party market figures. When the chain cannot be read, the fields a
 * provider also gives are shown under the provider's name, and the rest say that they are unavailable.
 */
export function ChainFacts({ token }: { token: MarketToken }) {
  const t = useTranslations("market.detail");
  const locale = useLocale();
  const { data, error } = useApi<OzrnOnChain & { readAt: string }>(`/api/market/mint/${token.id}`);
  const none = <span className="text-fg-subtle">{t("unavailable")}</span>;
  const authority = (v: string | null | undefined) => (v === undefined ? none : v === null ? <Badge tone="positive">{t("revoked")}</Badge>
    : <span className="flex flex-wrap items-center justify-end gap-2"><Badge tone="warning">{t("active")}</Badge><Address value={v} href={explorerUrl("address", v, "mainnet")} /></span>);
  const program = data ? data.program : token.tokenProgram ? (token.tokenProgram === TOKEN_2022_PROGRAM_ID ? "TOKEN_2022" : "SPL_TOKEN") : null;
  const uri = data?.uri ? safeHref(data.uri) : null;
  const rows: [string, React.ReactNode][] = [
    ["mint", <Address key="mint" value={token.id} head={6} tail={6} href={explorerUrl("token", token.id, "mainnet")} />],
    ["network", "Solana Mainnet"],
    ["standard", program ? (program === "TOKEN_2022" ? "Token-2022" : "SPL Token") : none],
    ["decimals", (data?.decimals ?? token.decimals) != null ? formatNumber(data?.decimals ?? token.decimals, locale) : none],
    ["supply", data ? <span dir="ltr">{formatNumber(Number(fromBaseUnits(data.supply, data.decimals)), locale)}</span> : none],
    ["mintAuthority", authority(data ? data.mintAuthority : token.mintAuthority)],
    ["freezeAuthority", authority(data ? data.freezeAuthority : token.freezeAuthority)],
    ["updateAuthority", authority(data?.updateAuthority)],
    ["metadata", uri ? <a href={uri} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-accent hover:underline">{t("openMetadata")} <ExternalLink className="size-3" /></a> : none],
  ];
  return (
    <Card data-testid="chain-facts" data-source={data ? "chain" : error ? "provider" : "loading"}>
      <CardHeader className="flex-wrap gap-2"><CardTitle>{t("facts")}</CardTitle>
        {data ? <Badge tone="positive">{t("fromChain")}</Badge> : error ? <Badge tone="warning">{t("fromProvider", { name: PROVIDER_NAMES[token.source] ?? token.source })}</Badge> : null}</CardHeader>
      <CardContent>
        <dl className="divide-y divide-border">
          {rows.map(([k, v]) => (
            <div key={k} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2.5 text-sm first:pt-0">
              <dt className="text-fg-muted">{t(k)}</dt><dd className="min-w-0 text-end font-medium">{data || error ? v : <Skeleton className="h-5 w-24" />}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs leading-relaxed text-fg-muted">{t("factsNote")}</p>
        <Button variant="secondary" size="sm" className="mt-3 w-full" asChild><Link href="/app/trade/history"><History /> {t("myTrades")}</Link></Button>
      </CardContent>
    </Card>
  );
}
