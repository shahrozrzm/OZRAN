"use client";
import { useLocale, useTranslations } from "next-intl";
import { BadgeCheck, Star, ArrowLeftRight, ScanSearch, Globe, ExternalLink, ShieldCheck, ShieldAlert, HelpCircle } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Address, ChangePill, EmptyState, ErrorState, Notice, Skeleton, Stat } from "@/components/ui/misc";
import { TokenIcon } from "./token-icon";
import { PriceAlertButton } from "@/components/alerts/price-alerts";
import { PriceChart } from "./price-chart";
import { useApi } from "@/lib/client/use-fetch";
import { useFavorites } from "@/lib/client/use-favorites";
import { explorerUrl, solscanUrl, TOKEN_2022_PROGRAM_ID } from "@/lib/solana/constants";
import { cn, formatNumber, formatUsd, safeHref, timeAgo } from "@/lib/utils";
import type { MarketPair, MarketToken, Timeframe } from "@/lib/market/types";

type Res = { token: MarketToken; pairs: MarketPair[]; pairsAvailable: boolean; links: { websites?: { url: string }[]; socials?: { type: string; url: string }[] } | null; timeframes: Timeframe[] };

function Authority({ label, value }: { label: string; value: string | null | undefined }) {
  const t = useTranslations("market.detail");
  const state = value === undefined ? "unknown" : value === null ? "revoked" : "active";
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5">
      <span className="flex items-center gap-2 text-sm">
        {state === "revoked" ? <ShieldCheck className="size-4 text-positive" /> : state === "active" ? <ShieldAlert className="size-4 text-warning" /> : <HelpCircle className="size-4 text-fg-subtle" />}
        {label}
      </span>
      <Badge tone={state === "revoked" ? "positive" : state === "active" ? "warning" : "neutral"}>{state === "revoked" ? t("revoked") : state === "active" ? t("active") : t("unknownAuth")}</Badge>
    </div>
  );
}

export function TokenDetail({ id }: { id: string }) {
  const t = useTranslations("market");
  const td = useTranslations("market.detail");
  const locale = useLocale();
  const { data, error, loading, refresh } = useApi<Res>(`/api/market/token/${encodeURIComponent(id)}`, { refreshMs: 30_000 });
  const { favorites, toggle } = useFavorites();

  if (loading && !data) return <div className="space-y-4"><Skeleton className="h-20" /><Skeleton className="h-96" /></div>;
  if ((error as { status?: number } | null)?.status === 404) return <EmptyState title={td("notFound")} description={td("notFoundDesc")} action={<Button variant="secondary" asChild><Link href={`/app/scanner/token?address=${id}`}><ScanSearch /> {td("openScanner")}</Link></Button>} />;
  if (error || !data) return <ErrorState message={error?.message} onRetry={refresh} />;
  const { token: tk, pairs } = data;
  const sol = tk.chain === "solana";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <TokenIcon src={tk.icon} symbol={tk.symbol} size={56} />
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 font-display text-2xl font-semibold tracking-tight">{tk.name}{tk.verified && <BadgeCheck className="size-5 text-signal" />}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-fg-muted">
              <span className="font-medium text-fg">{tk.symbol}</span>
              {sol && <Address value={tk.id} href={explorerUrl("token", tk.id, "mainnet")} />}
              {tk.tokenProgram === TOKEN_2022_PROGRAM_ID && <Badge tone="signal">Token-2022</Badge>}
              {tk.launchpad && <Badge>{td("launchpad")}: {tk.launchpad}</Badge>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-6">
          <div><p className="font-display text-3xl font-semibold tabular" dir="ltr">{formatUsd(tk.priceUsd, locale)}</p><p className="text-sm"><ChangePill value={tk.change24h} locale={locale} /> <span className="text-fg-subtle">24h</span></p></div>
          <div className="flex min-w-0 flex-wrap gap-2">
            <Button variant="secondary" size="icon" onClick={() => toggle(tk.id)} aria-label={t("favorite")} aria-pressed={favorites.has(tk.id)}><Star className={cn(favorites.has(tk.id) && "fill-accent text-accent")} /></Button>
            <PriceAlertButton assetId={tk.id} symbol={tk.symbol} priceUsd={tk.priceUsd} />
            {sol && <Button variant="secondary" asChild><Link href={`/app/scanner/token?address=${tk.id}`}><ScanSearch /> {td("openScanner")}</Link></Button>}
            {sol && <Button variant="metal" asChild><Link href={`/app/trade?output=${tk.id}`}><ArrowLeftRight /> {td("trade")}</Link></Button>}
          </div>
        </div>
      </div>

      {!sol && <Notice tone="signal">{td("external")}</Notice>}

      <Card><CardContent className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label={t("marketCap")} value={<span dir="ltr">{formatUsd(tk.marketCap, locale, { compact: true })}</span>} />
        <Stat label={t("fdv")} value={<span dir="ltr">{formatUsd(tk.fdv, locale, { compact: true })}</span>} />
        <Stat label={t("volume24h")} value={<span dir="ltr">{formatUsd(tk.volume24h, locale, { compact: true })}</span>} />
        <Stat label={t("liquidity")} value={<span dir="ltr">{formatUsd(tk.liquidity, locale, { compact: true })}</span>} />
        <Stat label={t("holders")} value={formatNumber(tk.holders, locale, { compact: true })} />
        <Stat label={t("circulating")} value={formatNumber(tk.circulatingSupply, locale, { compact: true })} sub={<span className="text-fg-subtle">{t("totalSupply")}: {formatNumber(tk.totalSupply, locale, { compact: true })}</span>} />
      </CardContent></Card>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card><CardHeader><CardTitle>{td("chart")}</CardTitle></CardHeader><CardContent><PriceChart assetId={tk.id} timeframes={data.timeframes} /></CardContent></Card>
        <div className="space-y-4">
          {sol && (
            <Card>
              <CardHeader><CardTitle>{td("security")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <Authority label={td("mintAuthority")} value={tk.mintAuthority} />
                <Authority label={td("freezeAuthority")} value={tk.freezeAuthority} />
                <div className="grid grid-cols-3 gap-2 pt-2 text-center">
                  <Stat label={td("buys")} value={formatNumber(tk.buys24h, locale, { compact: true })} />
                  <Stat label={td("sells")} value={formatNumber(tk.sells24h, locale, { compact: true })} />
                  <Stat label={td("traders")} value={formatNumber(tk.traders24h, locale, { compact: true })} />
                </div>
                {tk.organicScore != null && <p className="pt-1 text-xs text-fg-muted">{td("organicScore")}: {formatNumber(tk.organicScore, locale, { maxFrac: 1 })} / 100</p>}
                {tk.createdAt && <p className="text-xs text-fg-muted">{td("created")}: {timeAgo(tk.createdAt, locale)}</p>}
                <Button variant="secondary" size="sm" className="mt-2 w-full" asChild><Link href={`/app/scanner/token?address=${tk.id}`}>{td("openScanner")}</Link></Button>
              </CardContent>
            </Card>
          )}
          {(data.links?.websites?.length || data.links?.socials?.length || sol) && (
            <Card>
              <CardHeader><CardTitle>{td("links")}</CardTitle></CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {data.links?.websites?.map((w) => { const href = safeHref(w.url); return href ? <Button key={w.url} size="sm" variant="secondary" asChild><a href={href} target="_blank" rel="noopener noreferrer nofollow"><Globe /> {new URL(href).hostname}</a></Button> : null; })}
                {data.links?.socials?.map((s) => { const href = safeHref(s.url); return href ? <Button key={s.url} size="sm" variant="secondary" asChild><a href={href} target="_blank" rel="noopener noreferrer nofollow">{s.type}</a></Button> : null; })}
                {sol && <Button size="sm" variant="ghost" asChild><a href={solscanUrl("token", tk.id, "mainnet")} target="_blank" rel="noopener noreferrer">Solscan <ExternalLink /></a></Button>}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {sol && (
        <Card className="overflow-hidden">
          <CardHeader><CardTitle>{td("pairs")}</CardTitle><span className="text-xs text-fg-subtle">DexScreener</span></CardHeader>
          <div className="mt-3 overflow-x-auto">
            {!data.pairsAvailable ? <p className="px-5 pb-5 text-sm text-fg-muted">{td("pairsUnavailable")}</p> : pairs.length === 0 ? <p className="px-5 pb-5 text-sm text-fg-muted">{td("noPairs")}</p> : (
              <table className="w-full min-w-[640px] text-sm">
                <thead className="border-b border-border text-xs text-fg-subtle"><tr>
                  <th className="px-5 py-2.5 text-start font-medium">{td("dex")}</th><th className="px-3 py-2.5 text-start font-medium">{td("pair")}</th>
                  <th className="px-3 py-2.5 text-end font-medium">{t("price")}</th><th className="px-3 py-2.5 text-end font-medium">{t("liquidity")}</th>
                  <th className="px-3 py-2.5 text-end font-medium">{t("volume24h")}</th><th className="px-5 py-2.5 text-end font-medium">{td("buys")} / {td("sells")}</th>
                </tr></thead>
                <tbody>
                  {pairs.slice(0, 12).map((p) => (
                    <tr key={p.pairAddress} className="border-b border-border last:border-0 hover:bg-surface-2/60">
                      <td className="px-5 py-2.5 capitalize"><a href={safeHref(p.url) ?? undefined} target="_blank" rel="noopener noreferrer" className="hover:text-accent">{p.dex}</a></td>
                      <td className="px-3 py-2.5" dir="ltr">{p.baseSymbol}/{p.quoteSymbol}</td>
                      <td className="px-3 py-2.5 text-end tabular" dir="ltr">{formatUsd(p.priceUsd, locale)}</td>
                      <td className="px-3 py-2.5 text-end tabular" dir="ltr">{formatUsd(p.liquidityUsd, locale, { compact: true })}</td>
                      <td className="px-3 py-2.5 text-end tabular" dir="ltr">{formatUsd(p.volume24h, locale, { compact: true })}</td>
                      <td className="px-5 py-2.5 text-end tabular"><span className="text-positive">{formatNumber(p.buys24h, locale)}</span> / <span className="text-negative">{formatNumber(p.sells24h, locale)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
