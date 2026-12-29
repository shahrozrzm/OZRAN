"use client";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Address, Notice, Skeleton } from "@/components/ui/misc";
import { TOKENOMICS, UTILITIES, type OzrnState, type UtilityStatus } from "@/lib/ozrn";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, fromBaseUnits, safeHref } from "@/lib/utils";

/** On-chain fields come only from Mainnet; before launch there is nothing on chain to show. */
export function HubTokenInfo({ mint, state, poolCreatedAt }: { mint: string | null; state: OzrnState | null; poolCreatedAt?: string | null }) {
  const t = useTranslations("ozrn");
  const locale = useLocale();
  const oc = state?.onChain ?? null;
  const waiting = !!mint && !state;
  const pending = <span className="text-fg-muted">{mint ? t("notAvailable") : t("notLaunched")}</span>;
  const authority = (v: string | null) => (v === null ? <Badge tone="positive">{t("revoked")}</Badge> : <Address value={v} href={explorerUrl("address", v, "mainnet")} />);
  const uri = oc?.uri ? safeHref(oc.uri) : null;
  const rows: [string, React.ReactNode][] = [
    ["name", oc?.name ?? <span>OZRAN {!mint && <Badge>{t("planned")}</Badge>}</span>],
    ["symbol", oc?.symbol ?? <span dir="ltr">OZRN {!mint && <Badge>{t("planned")}</Badge>}</span>],
    ["mint", mint ? <Address value={mint} head={6} tail={6} href={explorerUrl("token", mint, "mainnet")} /> : <span className="text-fg-muted">{t("notPublished")}</span>],
    ["network", mint ? "Solana Mainnet" : <span>Solana <Badge>{t("planned")}</Badge></span>],
    ["standard", oc ? (oc.program === "TOKEN_2022" ? "Token-2022" : "SPL Token") : pending],
    ["decimals", oc ? formatNumber(oc.decimals, locale) : pending],
    ["totalSupply", oc ? formatNumber(Number(fromBaseUnits(oc.supply, oc.decimals)), locale) : pending],
    ["mintAuthority", oc ? authority(oc.mintAuthority) : pending],
    ["freezeAuthority", oc ? authority(oc.freezeAuthority) : pending],
    ["updateAuthority", oc ? authority(oc.updateAuthority) : pending],
    ["created", poolCreatedAt ? new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(poolCreatedAt)) : pending],
    ["metadata", uri ? <a href={uri} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-accent hover:underline">{t("openMetadata")} <ExternalLink className="size-3" /></a> : pending],
    ["verification", mint ? (oc ? <Badge tone="positive">{t("readFromChain")}</Badge> : <Badge tone="warning">{t("pendingVerification")}</Badge>) : <Badge>{t("notLaunched")}</Badge>],
  ];
  return (
    <Card><CardContent>
      <dl className="divide-y divide-border">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 text-sm first:pt-0 last:pb-0">
            <dt className="text-fg-muted">{t(`info.${k}`)}</dt><dd className="min-w-0 text-end font-medium">{waiting ? <Skeleton className="h-5 w-24" /> : v}</dd>
          </div>
        ))}
      </dl>
    </CardContent></Card>
  );
}

const BAR = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];

/** The owner's plan. Shares are of the planned supply; nothing here is read from the chain. */
export function HubTokenomics({ live }: { /** The token exists. */ live: boolean }) {
  const t = useTranslations("ozrn");
  const locale = useLocale();
  const { supply, lockMonths, decidedAt, allocations } = TOKENOMICS;
  const pct = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  return (
    <Card data-testid="hub-tokenomics"><CardContent>
      <p className="flex flex-wrap items-baseline justify-between gap-2"><span className="text-sm text-fg-muted">{t("plannedSupply")}</span><span className="tabular font-display text-2xl font-semibold">{formatNumber(supply, locale)}</span></p>
      <div className="mt-4 flex h-4 gap-0.5 overflow-hidden rounded-full" aria-hidden>{allocations.map((a, i) => <span key={a.key} style={{ width: `${a.percent}%`, background: BAR[i] }} />)}</div>
      <ul className="mt-4 grid gap-3 text-sm">{allocations.map((a, i) => (
        <li key={a.key} className="flex items-start gap-2.5">
          <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: BAR[i] }} />
          <span className="min-w-0">{t(`alloc.${a.key}`)}{a.key !== "community" && <span className="block text-xs text-fg-muted">{a.locked ? t("allocLocked", { n: formatNumber(lockMonths, locale) }) : t("allocUnlocked")}</span>}</span>
          <span className="ms-auto text-end"><span className="tabular block font-medium">{pct.format(a.percent / 100)}</span><span className="tabular block text-xs text-fg-muted">{formatNumber((supply * a.percent) / 100, locale)}</span></span>
        </li>
      ))}</ul>
      <Notice className="mt-4" tone="neutral">{t(live ? "tokenomicsLive" : "tokenomicsPlan", { date: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(decidedAt)) })}</Notice>
    </CardContent></Card>
  );
}

const TONE: Record<UtilityStatus, "positive" | "signal" | "warning" | "neutral"> = { available: "positive", testing: "signal", inDevelopment: "warning", planned: "neutral", notAvailable: "neutral" };

export function HubUtility() {
  const t = useTranslations("ozrn");
  return (
    <div>
      <ul className="grid gap-4 sm:grid-cols-2">
        {UTILITIES.map((u) => (
          <li key={u.key} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-display font-semibold">{t(`utilities.${u.key}.h`)}</h3><Badge tone={TONE[u.status]}>{t(`utilityStatus.${u.status}`)}</Badge></div>
            <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t(`utilities.${u.key}.body`)}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm leading-relaxed text-fg-muted">{t("utility")}</p>
    </div>
  );
}
