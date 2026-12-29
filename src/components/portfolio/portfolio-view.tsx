"use client";
import { useMemo, useState } from "react";
import { useUsd } from "@/lib/client/use-usd";
import { useLocale, useTranslations } from "next-intl";
import { PieChart, QrCode, Wallet } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Address, ChangePill, EmptyState, ErrorState, Notice, Skeleton, Stat } from "@/components/ui/misc";
import { Select } from "@/components/ui/input";
import { AllocationDonut } from "@/components/charts/simple-charts";
import { TokenIcon } from "@/components/market/token-icon";
import { useNetwork } from "@/components/providers/network-provider";
import { useApi } from "@/lib/client/use-fetch";
import { formatNumber, shortAddress, timeAgo } from "@/lib/utils";
import { AnimatedNumber } from "@/components/ui/live";
import { ReceiveDialog } from "@/components/shell/receive-dialog";
import { PortfolioRisk } from "./portfolio-risk";

type Pos = { mint: string; symbol: string | null; name: string | null; icon: string | null; uiAmount: number; priceUsd: number | null; valueUsd: number | null; change24h: number | null; wallets: Record<string, number>; likelyNft: boolean };
type Res = { network: string; wallets: { address: string; label: string | null; valueUsd: number | null; error: boolean }[]; positions: Pos[]; totals: { valueUsd: number | null; change24hUsd: number | null; change24hPct: number | null; unpriced: number; assets: number } | null; errors: { address: string; message: string }[]; readAt?: string };

export function PortfolioView() {
  const t = useTranslations("portfolio");
  const tc = useTranslations("common");
  const tw = useTranslations("wallet.receive");
  const locale = useLocale();
  const usd = useUsd();
  const { network } = useNetwork();
  const [picked, setWallet] = useState("all");
  const [hideSmall, setHideSmall] = useState(true);
  const [receiving, setReceiving] = useState<string | null>(null);
  const { data, error, loading, refresh } = useApi<Res>(`/api/portfolio?network=${network}`, { refreshMs: 120_000 });

  // A wallet that was removed from the account since is no choice any more.
  const wallet = data?.wallets.some((w) => w.address === picked) ? picked : "all";

  const rows = useMemo(() => {
    if (!data) return [];
    return data.positions
      .map((p) => (wallet === "all" ? p : { ...p, uiAmount: p.wallets[wallet] ?? 0, valueUsd: p.priceUsd != null ? (p.wallets[wallet] ?? 0) * p.priceUsd : null }))
      .filter((p) => p.uiAmount > 0 && (!hideSmall || p.valueUsd == null || p.valueUsd >= 1));
  }, [data, wallet, hideSmall]);
  const allocation = useMemo(() => {
    const r = rows.filter((p) => (p.valueUsd ?? 0) > 0).map((p) => ({ label: p.symbol ?? shortAddress(p.mint), value: p.valueUsd! }));
    const top = r.slice(0, 7);
    const rest = r.slice(7).reduce((s, x) => s + x.value, 0);
    return rest > 0 ? [...top, { label: tc("other"), value: rest }] : top;
  }, [rows, tc]);

  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (loading && !data) return <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-80" /></div>;
  if (!data) return null;
  if (!data.wallets.length) return <EmptyState icon={<Wallet className="size-5" />} title={t("noWallets")} description={t("noWalletsDesc")} action={<Button asChild variant="secondary"><Link href="/app/settings?tab=wallet">{t("linkWallet")}</Link></Button>} />;

  const total = wallet === "all" ? data.totals?.valueUsd ?? null : data.wallets.find((w) => w.address === wallet)?.valueUsd ?? null;
  return (
    <div className="space-y-6">
      {data.errors.length > 0 && <Notice tone="warning">{t("partial", { n: data.errors.length })}</Notice>}
      {network === "devnet" && <Notice tone="signal">{t("devnetNote")}</Notice>}
      <Card className="grid grid-cols-2 gap-x-4 gap-y-5 p-5 lg:grid-cols-4">
        <Stat label={t("totalValue")} value={<span className="sensitive">{network === "mainnet" && total != null ? <AnimatedNumber value={total} from={0} format={(v) => usd(v)} /> : "—"}</span>} sub={data.totals?.unpriced ? t("unpriced", { n: data.totals.unpriced }) : undefined} />
        <Stat label={t("change24h")} value={data.totals?.change24hUsd != null && wallet === "all" ? <span className="sensitive flex items-center gap-2">{usd(data.totals.change24hUsd)} <ChangePill value={data.totals.change24hPct} locale={locale} /></span> : "—"} />
        <Stat label={t("assets")} value={<AnimatedNumber value={rows.length} from={0} format={(v) => formatNumber(Math.round(v), locale)} />} />
        <Stat label={t("wallets")} value={formatNumber(data.wallets.length, locale)} sub={data.readAt ? t("readAt", { time: timeAgo(data.readAt, locale) }) : undefined} />
      </Card>

      {data.positions.length > 0 && <PortfolioRisk network={network} positions={data.positions} />}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="overflow-hidden">
          <CardHeader className="flex-wrap gap-3">
            <CardTitle>{t("holdings")}</CardTitle>
            <div className="flex flex-wrap items-center gap-3">
              <label className="-my-2 flex cursor-pointer items-center gap-2 py-2 text-xs text-fg-muted"><input type="checkbox" className="size-4 accent-[var(--accent)]" checked={hideSmall} onChange={(e) => setHideSmall(e.target.checked)} /> {t("hideSmall")}</label>
              <Select value={wallet} onChange={(e) => setWallet(e.target.value)} aria-label={t("wallet")} className="h-8 w-48 text-xs">
                <option value="all">{t("allWallets")}</option>
                {data.wallets.map((w) => <option key={w.address} value={w.address}>{w.label || shortAddress(w.address, 4, 4)}</option>)}
              </Select>
            </div>
          </CardHeader>
          {!rows.length ? <p className="border-t border-border px-5 py-12 text-center text-sm text-fg-muted">{t("noAssets")}</p> : <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <caption className="sr-only">{t("holdings")}</caption>
              <thead><tr className="border-y border-border text-xs text-fg-subtle"><th scope="col" className="px-5 py-2.5 text-start font-medium">{t("asset")}</th><th scope="col" className="px-3 py-2.5 text-end font-medium">{t("balance")}</th><th scope="col" className="px-3 py-2.5 text-end font-medium">{t("price")}</th><th scope="col" className="px-3 py-2.5 text-end font-medium">24h</th><th scope="col" className="px-5 py-2.5 text-end font-medium">{t("value")}</th></tr></thead>
              <tbody className="divide-y divide-border">
                {rows.map((p) => (
                  <tr key={p.mint}>
                    <td className="px-5 py-3"><Link href={`/app/market/${p.mint}`} className="flex items-center gap-3 hover:text-accent"><TokenIcon src={p.icon} symbol={p.symbol ?? "?"} size={28} /><span><span className="block font-medium">{p.symbol ?? shortAddress(p.mint, 4, 4)}</span>{p.name && <span className="block text-xs text-fg-muted">{p.name}</span>}</span></Link></td>
                    <td className="sensitive px-3 py-3 text-end tabular">{formatNumber(p.uiAmount, locale, { compact: true })}</td>
                    <td className="px-3 py-3 text-end tabular">{p.priceUsd != null ? usd(p.priceUsd) : "—"}</td>
                    <td className="px-3 py-3 text-end"><ChangePill value={p.change24h} locale={locale} /></td>
                    <td className="sensitive px-5 py-3 text-end font-medium tabular">{p.valueUsd != null ? usd(p.valueUsd) : <span className="text-fg-subtle">{t("noPrice")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
        </Card>
        <div className="space-y-6">
          <Card><CardHeader><CardTitle>{t("allocation")}</CardTitle></CardHeader><CardContent>{allocation.length ? <AllocationDonut data={allocation} /> : <EmptyState icon={<PieChart className="size-5" />} title={tc("notAvailable")} />}</CardContent></Card>
          <Card>
            <CardHeader><CardTitle>{t("byWallet")}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {data.wallets.map((w) => (
                <div key={w.address} className="flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0"><p className="truncate">{w.label || t("wallet")}</p><Address value={w.address} className="text-xs text-fg-muted" /></div>
                  <span className="sensitive ms-auto tabular">{w.error ? t("unavailable") : network === "mainnet" && w.valueUsd != null ? usd(w.valueUsd) : "—"}</span>
                  <Button size="sm" variant="secondary" onClick={() => setReceiving(w.address)} aria-label={tw("title")} data-testid="portfolio-receive"><QrCode /></Button>
                </div>
              ))}
              {receiving && <ReceiveDialog address={receiving} network={network} open onOpenChange={(o) => !o && setReceiving(null)} />}
            </CardContent>
          </Card>
        </div>
      </div>
      <p className="text-xs text-fg-subtle">{t("note")}</p>
    </div>
  );
}
