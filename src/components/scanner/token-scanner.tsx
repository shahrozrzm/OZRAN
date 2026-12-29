"use client";
import { useState } from "react";
import { useUsd } from "@/lib/client/use-usd";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { ShieldCheck, ShieldAlert, AlertTriangle, Info, HelpCircle, ExternalLink, Layers } from "lucide-react";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Address, ErrorState, Notice, Skeleton, Stat } from "@/components/ui/misc";
import { TelegramIcon } from "@/components/brand/social-links";
import { TokenIcon } from "@/components/market/token-icon";
import { ScanInput } from "./scan-input";
import { ShareScan } from "./share-scan";
import { useScanNetwork } from "./use-scan-network";
import { useApi } from "@/lib/client/use-fetch";
import { useNetwork } from "@/components/providers/network-provider";
import { explorerUrl } from "@/lib/solana/constants";
import { cn, formatNumber, fromBaseUnits, safeHref } from "@/lib/utils";
import type { TokenScan, IndicatorLevel } from "@/lib/solana/scan-token";

const LEVEL_STYLE: Record<IndicatorLevel, { icon: typeof Info; tone: "positive" | "signal" | "warning" | "negative" | "neutral"; text: string }> = {
  ok: { icon: ShieldCheck, tone: "positive", text: "text-positive" },
  info: { icon: Info, tone: "signal", text: "text-signal" },
  caution: { icon: AlertTriangle, tone: "warning", text: "text-warning" },
  warning: { icon: ShieldAlert, tone: "negative", text: "text-negative" },
  unknown: { icon: HelpCircle, tone: "neutral", text: "text-fg-subtle" },
};

export function TokenScanner() {
  // Captured once per mount: rendering stays pure while "age" reflects when the page was opened.
  const [nowSec] = useState(() => Math.floor(Date.now() / 1000));
  const t = useTranslations("scanner.token");
  const tm = useTranslations("market");
  const tc = useTranslations("common");
  const locale = useLocale();
  const usd = useUsd();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { network: appNetwork } = useNetwork();
  const address = params.get("address");
  const [network, setNetwork] = useScanNetwork(params, appNetwork);
  const { data, error, loading, refresh } = useApi<TokenScan>(address ? `/api/scanner/token/${address}?network=${network}` : null);

  const scan = (a: string) => router.replace(`${pathname}?address=${a}&network=${network}`);
  const changeNet = (n: "devnet" | "mainnet") => { setNetwork(n); if (address) router.replace(`${pathname}?address=${address}&network=${n}`); };

  const indText = (key: string, level: IndicatorLevel, value: unknown) => {
    const k = `ind.${key}.${level}`;
    return t.has(k) ? t(k, { value: typeof value === "number" ? formatNumber(value, locale) : String(value ?? "") }) : null;
  };

  return (
    <div className="space-y-6">
      <ScanInput initial={address ?? ""} network={network} onNetwork={changeNet} onScan={scan} placeholder={t("placeholder")} busy={loading} label={t("scan")} />
      <a href="/api/telegram/scan-bot" target="_blank" rel="noopener noreferrer" data-testid="scan-telegram-bot" className="-mt-3 inline-flex min-h-11 items-center gap-2 text-sm text-fg-muted underline-offset-4 hover:text-fg hover:underline"><TelegramIcon className="size-4 shrink-0" />{t("telegramBot")}</a>

      {!address && <ScannerIntro onTry={(mint) => { setNetwork("mainnet"); router.replace(`${pathname}?address=${mint}&network=mainnet`); }} />}

      {loading && !data && (
        <div className="space-y-4" aria-live="polite"><p className="text-sm text-fg-muted">{t("scanning")}</p><Skeleton className="h-28" /><div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-72" /><Skeleton className="h-72" /></div></div>
      )}

      {error && ((error as { status?: number }).status === 404
        ? <Notice tone="warning" title={t("notMint", { network })}>{t("tryOther")} <Link href={`/app/scanner/wallet?address=${address}&network=${network}`} className="text-accent underline">→</Link></Notice>
        : <ErrorState message={error.message} onRetry={refresh} />)}

      {data && address === data.mint && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
          {/* Header + summary */}
          <Card>
            <CardContent className="flex flex-col gap-5 md:flex-row md:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <TokenIcon src={data.market?.icon} symbol={data.metadata?.symbol ?? data.market?.symbol ?? "?"} size={52} />
                <div className="min-w-0">
                  <p className="font-display text-xl font-semibold">{data.metadata?.name || data.market?.name || tc("unknown")} {(data.metadata?.symbol || data.market?.symbol) !== (data.metadata?.name || data.market?.name) && <span className="text-fg-muted">{data.metadata?.symbol || data.market?.symbol}</span>}</p>
                  <Address value={data.mint} head={8} tail={8} href={explorerUrl("address", data.mint, data.network)} />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {data.summary.warnings > 0 ? <Badge tone="negative" className="px-3 py-1 text-xs"><ShieldAlert />{t("summaryWarn", { count: data.summary.warnings })}</Badge>
                  : <Badge tone="positive" className="px-3 py-1 text-xs"><ShieldCheck />{t("summaryNone")}</Badge>}
                {data.summary.cautions > 0 && <Badge tone="warning" className="px-3 py-1 text-xs">{t("summaryCaution", { count: data.summary.cautions })}</Badge>}
                {data.network === "mainnet" && data.market && <Button size="sm" variant="secondary" asChild><Link href={`/app/market/${data.mint}`}>{t("viewMarket")}</Link></Button>}
                <ShareScan data={data} />
              </div>
            </CardContent>
            <div className="border-t border-border px-5 py-3"><p className="text-xs leading-relaxed text-fg-muted">{t("disclaimer")}</p></div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Security indicators */}
            <Card>
              <CardHeader><CardTitle>{t("security")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {data.indicators.map((i) => {
                  const st = LEVEL_STYLE[i.level];
                  const Icon = st.icon;
                  return (
                    <div key={i.key} className="flex gap-3 rounded-xl border border-border p-3" data-testid={`indicator-${i.key}`}>
                      <Icon className={cn("mt-0.5 size-4 shrink-0", st.text)} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-medium">{t.has(`ind.${i.key}.title`) ? t(`ind.${i.key}.title`) : i.key}</p>
                          <Badge tone={st.tone}>{t(`levels.${i.level}`)}</Badge>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-fg-muted">{indText(i.key, i.level, i.value)}</p>
                        {typeof i.value === "string" && i.value.length > 30 && <Address value={i.value} className="mt-1 text-xs" />}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {/* Token info */}
            <Card>
              <CardHeader><CardTitle>{t("info")}</CardTitle></CardHeader>
              <CardContent>
                <dl className="divide-y divide-border text-sm">
                  {[
                    [t("program"), data.program === "TOKEN_2022" ? "Token-2022" : "SPL Token"],
                    [t("decimals"), data.decimals],
                    [t("supply"), <span key="s" dir="ltr" className="tabular">{formatNumber(Number(fromBaseUnits(data.supply, data.decimals)), locale)}</span>],
                    [t("updateAuthority"), data.metadata?.updateAuthority ? <Address key="u" value={data.metadata.updateAuthority} /> : "—"],
                    [t("metadataUri"), safeHref(data.metadata?.uri) ? <a key="m" href={safeHref(data.metadata?.uri)!} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-[220px] items-center gap-1 truncate text-accent" dir="ltr">{data.metadata!.uri!.replace(/^https?:\/\//, "")}<ExternalLink className="size-3 shrink-0" /></a> : "—"],
                    [t("extensions"), data.extensions.length ? <span key="e" className="flex flex-wrap justify-end gap-1">{data.extensions.map((e) => <Badge key={e}>{e}</Badge>)}</span> : "—"],
                    [t("created"), data.creation?.blockTime ? (data.creation.exact ? new Date(data.creation.blockTime * 1000).toLocaleString(locale) : (nowSec - data.creation.blockTime > 86400 ? t("createdAtLeast", { date: new Date(data.creation.blockTime * 1000).toLocaleDateString(locale) }) : t("createdHighActivity"))) : "—"],
                  ].map(([k, v], idx) => (
                    <div key={idx} className="flex items-center justify-between gap-4 py-2.5"><dt className="text-fg-muted">{k}</dt><dd className="text-end">{v}</dd></div>
                  ))}
                </dl>
              </CardContent>
            </Card>
          </div>

          {/* Holders */}
          <Card className="overflow-hidden">
            <CardHeader><CardTitle>{t("holders")}</CardTitle>{data.top10Percent != null && <Badge>{t("top10", { value: formatNumber(data.top10Percent, locale) })}</Badge>}</CardHeader>
            {data.holders.length === 0 ? <p className="px-5 pb-5 pt-3 text-sm text-fg-muted">{t("lim.holders")}</p> : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead className="border-b border-border text-xs text-fg-subtle"><tr><th className="px-5 py-2.5 text-start font-medium">#</th><th className="px-3 py-2.5 text-start font-medium">{t("owner")}</th><th className="px-3 py-2.5 text-end font-medium">{tc("amount")}</th><th className="px-5 py-2.5 text-end font-medium">{t("share")}</th></tr></thead>
                  <tbody>
                    {data.holders.slice(0, 20).map((h, i) => (
                      <tr key={h.address} className="border-b border-border last:border-0">
                        <td className="px-5 py-2.5 text-fg-subtle">{formatNumber(i + 1, locale)}</td>
                        <td className="px-3 py-2.5"><div className="flex flex-wrap items-center gap-2">{h.owner ? <Link href={`/app/scanner/wallet?address=${h.owner}&network=${data.network}`} className="hover:text-accent"><Address value={h.owner} /></Link> : <Address value={h.address} />}{h.ownerIsProgram && <Badge tone="signal"><Layers />{t("programOwned")}</Badge>}</div></td>
                        <td className="px-3 py-2.5 text-end tabular" dir="ltr">{formatNumber(Number(fromBaseUnits(h.amount, data.decimals)), locale, { compact: true })}</td>
                        <td className="px-5 py-2.5 text-end">
                          <div className="flex items-center justify-end gap-2"><span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-3"><span className="block h-full bg-metal" style={{ width: `${Math.min(100, h.percent)}%` }} /></span><span className="w-14 tabular">{formatNumber(h.percent, locale)}%</span></div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Market */}
          <Card>
            <CardHeader><CardTitle>{t("marketTitle")}</CardTitle></CardHeader>
            <CardContent>
              {!data.market ? <p className="text-sm text-fg-muted">{data.network === "devnet" ? t("lim.devnetMarket") : t("noMarket")}</p> : (
                <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6">
                  <Stat label={tm("price")} value={<span dir="ltr">{usd(data.market.priceUsd)}</span>} />
                  <Stat label={tm("marketCap")} value={<span dir="ltr">{usd(data.market.marketCap, { compact: true })}</span>} />
                  <Stat label={tm("fdv")} value={<span dir="ltr">{usd(data.market.fdv, { compact: true })}</span>} />
                  <Stat label={tm("liquidity")} value={<span dir="ltr">{usd(data.market.liquidity, { compact: true })}</span>} />
                  <Stat label={tm("volume24h")} value={<span dir="ltr">{usd(data.market.volume24h, { compact: true })}</span>} />
                  <Stat label={t("buysSells24h")} value={<span className="text-base"><span className="text-positive">{formatNumber(data.market.buys24h, locale, { compact: true })}</span> / <span className="text-negative">{formatNumber(data.market.sells24h, locale, { compact: true })}</span></span>} />
                </div>
              )}
              {data.pairs.length > 0 && (
                <div className="mt-6">
                  <p className="mb-2 text-xs font-medium text-fg-subtle">{t("pairs")}</p>
                  <div className="flex flex-wrap gap-2">
                    {data.pairs.slice(0, 10).map((p) => (
                      <a key={p.pairAddress} href={safeHref(p.url) ?? undefined} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-border px-3 py-2 text-xs hover:bg-surface-2">
                        <span className="capitalize">{p.dex}</span> · <span dir="ltr">{p.baseSymbol}/{p.quoteSymbol}</span> · <span className="tabular" dir="ltr">{usd(p.liquidityUsd, { compact: true })}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Notice tone="neutral" title={t("limitationsTitle")} icon={<Info />}>
            <ul className="mt-1 list-disc space-y-1 ps-4">{data.limitations.map((l) => <li key={l}>{t(`lim.${l}`)}</li>)}</ul>
          </Notice>
        </motion.div>
      )}
    </div>
  );
}

/** Well-known mainnet mints for a one-tap first scan. */
const EXAMPLES = [
  { symbol: "USDC", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  { symbol: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { symbol: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { symbol: "wSOL", mint: "So11111111111111111111111111111111111111112" },
];
const CHECKS = ["mintAuthority", "freezeAuthority", "metadataMutable", "concentration", "liquidity", "ext_permanentDelegate", "ext_transferHook", "age"];

function ScannerIntro({ onTry }: { onTry: (mint: string) => void }) {
  const t = useTranslations("scanner.token");
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="grid grid-cols-1 gap-4 lg:grid-cols-[1.4fr_1fr]" data-testid="scanner-intro">
      <Card>
        <CardHeader><CardTitle>{t("introChecks")}</CardTitle></CardHeader>
        <CardContent>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {CHECKS.map((k) => (
              <li key={k} className="flex items-center gap-2.5 rounded-xl border border-border px-3 py-2.5 text-sm">
                <ShieldCheck className="size-4 shrink-0 text-accent" />{t(`ind.${k}.title`)}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs leading-relaxed text-fg-subtle">{t("introNote")}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t("introTry")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {EXAMPLES.map((e) => (
            <button key={e.mint} type="button" onClick={() => onTry(e.mint)} className="group flex w-full items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-start transition-colors hover:border-border-strong hover:bg-surface-2" data-testid={`scan-example-${e.symbol}`}>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-3 font-display text-[10px] font-semibold text-fg-muted">{e.symbol.slice(0, 2).toUpperCase()}</span>
              <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{e.symbol}</span><span className="block truncate font-mono text-[11px] text-fg-subtle" dir="ltr">{e.mint}</span></span>
              <Badge>Mainnet</Badge>
            </button>
          ))}
        </CardContent>
      </Card>
    </motion.div>
  );
}
