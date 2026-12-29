"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { motion } from "motion/react";
import { AlertTriangle, CheckCircle2, CircleDashed, ExternalLink, Gauge, HelpCircle, RefreshCw } from "lucide-react";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Address, ErrorState, Notice, Skeleton, Stat } from "@/components/ui/misc";
import { AllocationDonut } from "@/components/charts/simple-charts";
import { TokenIcon } from "@/components/market/token-icon";
import { ReportButton } from "@/components/reports/report-button";
import { ScanInput } from "@/components/scanner/scan-input";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { cn, formatNumber, formatUsd, fromBaseUnits, safeHref, shortAddress } from "@/lib/utils";
import type { TrustReport as Report } from "@/lib/trust/analyze";
import type { Factor, RiskClass } from "@/lib/trust/score";

const CLASS_TONE: Record<RiskClass, "positive" | "signal" | "warning" | "negative"> = { lower: "positive", moderate: "signal", elevated: "warning", high: "negative" };
const CLASS_STROKE: Record<RiskClass, string> = { lower: "var(--positive)", moderate: "var(--signal)", elevated: "var(--warning)", high: "var(--negative)" };
const STATUS_ICON = { verified: CheckCircle2, estimated: CircleDashed, unavailable: HelpCircle } as const;
/** Factors whose value is a percentage. */
const PCT = new Set(["topHolders", "largestHolder", "programHeld", "creatorHolding", "liquidityDepth", "lpBurn", "vestingLocks"]);

export function ScoreRing({ score, riskClass, incomplete }: { score: number; riskClass: RiskClass; incomplete: boolean }) {
  const locale = useLocale();
  const r = 52, c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 120 120" className="size-32 shrink-0" role="img" aria-label={`${score}/100`} data-testid="trust-ring">
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--border)" strokeWidth="8" />
      <motion.circle cx="60" cy="60" r={r} fill="none" stroke={CLASS_STROKE[riskClass]} strokeWidth="8" strokeLinecap="round" strokeDasharray={c}
        initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - score / 100) }} transition={{ duration: 0.9, ease: "easeOut" }}
        transform="rotate(-90 60 60)" strokeOpacity={incomplete ? 0.55 : 1} />
      <text x="60" y="60" textAnchor="middle" dominantBaseline="central" className="fill-[var(--fg)] font-display text-[30px] font-semibold">{formatNumber(score, locale)}</text>
      <text x="60" y="84" textAnchor="middle" className="fill-[var(--fg-subtle)] text-[11px]" direction="ltr">/ {formatNumber(100, locale)}</text>
    </svg>
  );
}

export function TrustReport({ mint, network: initialNetwork }: { mint: string; network: "devnet" | "mainnet" }) {
  const t = useTranslations("trustScore");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [network, setNetwork] = useState(initialNetwork);
  const { data, error, loading, refresh } = useApi<Report>(`/api/trust/${mint}?network=${network}`);
  const go = (a: string, n = network) => router.push(`/app/trust/${a}?network=${n}`);

  const valueText = (f: Factor) => {
    if (f.value == null || f.value === "") return "—";
    if (typeof f.value === "number") {
      if (f.key === "ozranLp" && f.outcome === "locked") return t("daysLeft", { count: f.value });
      if (PCT.has(f.key) || f.key === "ozranLp" || (f.key === "creatorHistory" && f.outcome === "soldOwn")) return `${formatNumber(f.value, locale, { maxFrac: 2 })}%`;
      if (f.key === "creatorHistory") return t("launches", { count: f.value });
      if (f.key === "liquidity") return formatUsd(f.value, locale, { compact: true });
      if (f.key === "age") return t("days", { count: f.value });
      return formatNumber(f.value, locale);
    }
    return f.key === "mintAuthority" || f.key === "freezeAuthority" || f.key === "creatorHistory" ? shortAddress(f.value, 6, 6) : f.value;
  };

  return (
    <div className="space-y-6">
      <ScanInput initial={mint} network={network} onNetwork={(n) => { setNetwork(n); router.replace(`${pathname}?network=${n}`); }} onScan={(a) => go(a)} placeholder={t("placeholder")} busy={loading} label={t("analyze")} />

      {loading && !data && (
        <div className="space-y-4" aria-live="polite"><p className="text-sm text-fg-muted">{t("analyzing")}</p><Skeleton className="h-40" /><div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-72" /><Skeleton className="h-72" /></div></div>
      )}
      {error && ((error as { status?: number }).status === 404
        ? <Notice tone="warning" title={t("notMint", { network })}>{t("notMintHint")}</Notice>
        : <ErrorState message={error.message} onRetry={refresh} />)}

      {data && data.mint === mint && data.network === network && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6" data-testid="trust-report">
          {!data.complete && (
            <Notice tone="warning" icon={<AlertTriangle />} title={t("incomplete")}>
              <span data-testid="trust-incomplete">{t("incompleteBody", { factors: data.missing.map((k) => t(`factor.${k}.title`)).join(", ") })}</span>
            </Notice>
          )}

          <Card>
            <CardContent className="flex flex-col gap-6 md:flex-row md:items-center">
              <ScoreRing score={data.score} riskClass={data.riskClass} incomplete={!data.complete} />
              <div className="min-w-0 flex-1 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={CLASS_TONE[data.riskClass]} className="px-3 py-1 text-xs" data-testid="trust-class"><Gauge />{t(`class.${data.riskClass}`)}</Badge>
                  {!data.complete && <Badge tone="warning">{t("provisional")}</Badge>}
                  <Badge>{tc(data.network)}</Badge>
                </div>
                <div className="flex min-w-0 items-center gap-3">
                  <TokenIcon src={data.icon} symbol={data.symbol ?? "?"} size={40} />
                  <div className="min-w-0">
                    <p className="truncate font-display text-lg font-semibold">{data.name ?? tc("unknown")} {data.symbol && data.symbol !== data.name && <span className="text-fg-muted">{data.symbol}</span>}</p>
                    <Address value={data.mint} head={8} tail={8} href={explorerUrl("token", data.mint, data.network)} />
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-fg-subtle">{t("classNote")}</p>
              </div>
              <div className="flex flex-col gap-2 md:items-end">
                <Button size="sm" variant="secondary" asChild><a href={explorerUrl("token", data.mint, data.network)} target="_blank" rel="noopener noreferrer"><ExternalLink />{t("explorer")}</a></Button>
                <Button size="sm" variant="ghost" asChild><Link href={`/app/scanner/token?address=${data.mint}&network=${data.network}`}>{t("openScanner")}</Link></Button>
                {(data.ozran?.made || data.ozran?.curve) && <ReportButton type="token" id={data.mint} network={data.network} name={data.name ?? shortAddress(data.mint)} />}
                <p className="flex items-center gap-1.5 text-[11px] text-fg-subtle" data-testid="trust-fresh">
                  <RefreshCw className="size-3" />{t("fetchedAt", { time: new Date(data.fetchedAt).toLocaleString(locale) })}
                </p>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card><CardContent><Stat label={t("supply")} value={<span dir="ltr">{formatNumber(Number(fromBaseUnits(data.supply, data.decimals)), locale, { compact: true })}</span>} sub={t("decimals", { count: data.decimals })} /></CardContent></Card>
            <Card><CardContent><Stat label={t("program")} value={data.program === "TOKEN_2022" ? "Token-2022" : "SPL Token"} sub={data.extensions.length ? data.extensions.join(", ") : t("noExtensions")} /></CardContent></Card>
            <Card><CardContent><Stat label={t("mintAuth")} value={data.mintAuthority ? <span className="text-negative">{t("present")}</span> : <span className="text-positive">{t("revoked")}</span>} sub={data.mintAuthority ? shortAddress(data.mintAuthority, 6, 6) : t("verifiedOnChain")} /></CardContent></Card>
            <Card><CardContent><Stat label={t("freezeAuth")} value={data.freezeAuthority ? <span className="text-negative">{t("present")}</span> : <span className="text-positive">{t("revoked")}</span>} sub={data.freezeAuthority ? shortAddress(data.freezeAuthority, 6, 6) : t("verifiedOnChain")} /></CardContent></Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>{t("holdersTitle")}</CardTitle><CardDescription>{t("holdersNote")}</CardDescription></CardHeader>
              <CardContent>
                {data.holders.length === 0 ? <p className="text-sm text-fg-muted">{t("noHolders")}</p> : <HolderChart holders={data.holders} />}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>{t("liquidityTitle")}</CardTitle><CardDescription>{data.network === "mainnet" ? t("liquidityNote") : t("liquidityDevnet")}</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                {data.market && (
                  <div className="grid grid-cols-2 gap-3">
                    <Stat label={t("liquidity")} value={formatUsd(data.market.liquidityUsd, locale, { compact: true })} />
                    <Stat label={t("marketCap")} value={formatUsd(data.market.marketCapUsd, locale, { compact: true })} />
                    <Stat label={t("fdv")} value={formatUsd(data.market.fdvUsd, locale, { compact: true })} />
                    <Stat label={t("volume")} value={formatUsd(data.market.volume24h, locale, { compact: true })} />
                  </div>
                )}
                {data.pools.length > 0 && (
                  <ul className="space-y-1.5 text-sm">
                    {data.pools.map((p) => (
                      <li key={p.pairAddress} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
                        <span className="min-w-0 flex-1 truncate capitalize">{p.dex}</span>
                        <span className="tabular text-fg-muted" dir="ltr">{formatUsd(p.liquidityUsd, locale, { compact: true })}</span>
                        <a href={safeHref(p.url) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-fg-subtle hover:text-fg" aria-label={p.dex}><ExternalLink className="size-3.5" /></a>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-fg-subtle" data-testid="trust-lp">
                  {data.lp ? t("lpVerified", { pct: formatNumber(data.lp.burnedPct, locale, { maxFrac: 2 }), pool: shortAddress(data.lp.pool, 4, 4) }) : t("lpUnverified")}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle>{t("factorsTitle")}</CardTitle><CardDescription>{t("factorsNote")}</CardDescription></CardHeader>
            <CardContent className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("factorsTitle")}>
              <table className="w-full min-w-[640px] text-sm" data-testid="trust-factors">
                <thead><tr className="border-b border-border text-start text-xs text-fg-subtle">
                  <th className="py-2 pe-3 text-start font-medium">{t("colFactor")}</th><th className="py-2 pe-3 text-start font-medium">{t("colValue")}</th>
                  <th className="py-2 pe-3 text-end font-medium">{t("colImpact")}</th><th className="py-2 pe-3 text-start font-medium">{t("colStatus")}</th><th className="py-2 text-start font-medium">{t("colSource")}</th>
                </tr></thead>
                <tbody>
                  {data.factors.map((f) => {
                    const Icon = STATUS_ICON[f.status];
                    return (
                      <tr key={f.key} className="border-b border-border/60 align-top last:border-0" data-testid={`factor-${f.key}`}>
                        <td className="py-2.5 pe-3"><p className="font-medium">{t(`factor.${f.key}.title`)}</p><p className="mt-0.5 text-xs leading-relaxed text-fg-muted">{t(`factor.${f.key}.${f.outcome}`)}</p>
                          {f.key === "creatorHistory" && data.ozran?.creator && <Link href={`/app/launchpad/creators/${data.ozran.creator.wallet}?network=${network}`} className="mt-1 inline-block text-xs text-accent hover:underline" data-testid="trust-creator-link">{t("creatorProfile")}</Link>}</td>
                        <td className="py-2.5 pe-3 tabular" dir="ltr">{valueText(f)}</td>
                        <td className={cn("py-2.5 pe-3 text-end font-medium tabular", f.impact < 0 ? "text-negative" : "text-fg-subtle")} dir="ltr">{f.impact === 0 ? "0" : f.impact}</td>
                        <td className="py-2.5 pe-3"><span className={cn("inline-flex items-center gap-1 text-xs", f.status === "verified" ? "text-positive" : f.status === "estimated" ? "text-signal" : "text-fg-subtle")}><Icon className="size-3.5" />{t(`status.${f.status}`)}</span></td>
                        <td className="py-2.5 text-xs text-fg-muted">{t(`source.${f.source}`)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>{t("limitsTitle")}</CardTitle></CardHeader>
            <CardContent>
              <ul className="list-disc space-y-1.5 ps-5 text-sm text-fg-muted" data-testid="trust-limits">
                {data.limitations.filter((l) => t.has(`limit.${l}`)).map((l) => <li key={l}>{t(`limit.${l}`)}</li>)}
                <li>{t("limit.score")}</li>
              </ul>
            </CardContent>
          </Card>
        </motion.div>
      )}
    </div>
  );
}

function HolderChart({ holders }: { holders: Report["holders"] }) {
  const t = useTranslations("trustScore");
  const top = holders.slice(0, 7);
  const rest = Math.max(0, 100 - top.reduce((a, h) => a + h.percent, 0));
  const data = [
    ...top.map((h) => ({ label: `${h.ownerIsProgram ? t("programAccount") : t("wallet")} ${shortAddress(h.owner ?? h.address, 4, 4)}`, value: Math.round(h.percent * 100) / 100 })),
    ...(rest > 0.01 ? [{ label: t("otherHolders"), value: Math.round(rest * 100) / 100, other: true }] : []),
  ];
  return <AllocationDonut data={data} format="pct" />;
}
