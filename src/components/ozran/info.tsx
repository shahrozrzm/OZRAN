"use client";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink, PieChart } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Address, Notice, Skeleton } from "@/components/ui/misc";
import { ALLOCATIONS, TOKENOMICS, UTILITIES, type OzrnState, type Tokenomics, type UtilityStatus } from "@/lib/ozrn";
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

const BAR = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)"];

export function HubTokenomics({ config = TOKENOMICS }: { config?: Tokenomics | null }) {
  const t = useTranslations("ozrn");
  const locale = useLocale();
  if (!config) {
    return (
      <Card data-testid="hub-tokenomics-pre"><CardContent className="flex flex-col">
        <span className="grid size-12 place-items-center rounded-2xl border border-border bg-surface-2 text-accent"><PieChart className="size-5" aria-hidden /></span>
        <p className="mt-4 font-display text-lg font-semibold">{t("tokenomicsPreTitle")}</p>
        <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t("tokenomicsPre")}</p>
        <ul className="mt-5 grid gap-2">
          {ALLOCATIONS.map((a) => <li key={a} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3.5 py-2.5 text-sm"><span>{t(`alloc.${a}`)}</span><span className="text-xs text-fg-muted">{t("notDecided")}</span></li>)}
        </ul>
      </CardContent></Card>
    );
  }
  const pct = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  return (
    <Card><CardContent>
      <p className="text-sm text-fg-muted">{t("tokenomicsApproved", { date: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(config.approvedAt)) })}</p>
      <div className="mt-4 flex h-4 gap-0.5 overflow-hidden rounded-full" aria-hidden>{config.allocations.map((a, i) => <span key={a.key} style={{ width: `${a.percent}%`, background: BAR[i % BAR.length] }} />)}</div>
      <ul className="mt-4 grid gap-2 text-sm">{config.allocations.map((a, i) => <li key={a.key} className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-full" style={{ background: BAR[i % BAR.length] }} />{t(`alloc.${a.key}`)}<span className="ms-auto tabular font-medium">{pct.format(a.percent / 100)}</span></li>)}</ul>
      <Notice className="mt-4" tone="neutral">{t("tokenomicsPlan")}</Notice>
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
