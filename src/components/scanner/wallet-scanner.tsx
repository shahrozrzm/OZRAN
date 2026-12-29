"use client";
import { useEffect, useMemo, useState } from "react";
import { useUsd } from "@/lib/client/use-usd";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { ArrowDownLeft, ArrowUpRight, Repeat, Cpu, HelpCircle, Eye, EyeOff, ExternalLink, Lock } from "lucide-react";
import { toast } from "sonner";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Address, EmptyState, ErrorState, Notice, Skeleton, Stat, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { TokenIcon } from "@/components/market/token-icon";
import { AllocationDonut, BarSeries } from "@/components/charts/simple-charts";
import { ScanInput } from "./scan-input";
import { useScanNetwork } from "./use-scan-network";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { attempt } from "@/lib/client/attempt";
import { useAuth } from "@/components/providers/auth-provider";
import { useNetwork } from "@/components/providers/network-provider";
import { explorerUrl } from "@/lib/solana/constants";
import { cn, formatNumber, shortAddress, timeAgo } from "@/lib/utils";
import type { Holding, WalletTx } from "@/lib/solana/scan-wallet";

type WalletRes = {
  address: string; network: "devnet" | "mainnet"; sol: number; solPriceUsd: number | null; solValueUsd: number | null; holdings: Holding[];
  totalValueUsd: number | null; unpricedCount: number; pricing: "ok" | "unavailable" | "devnet"; nftCount: number; nftProvider: string | null;
  activity: { blockTime: number | null; exact: boolean; recentCount: number; recentTimes: number[] } | null;
};
type TxRes = { items: WalletTx[]; nextBefore: string | null };

const KIND_ICON = { transfer_in: ArrowDownLeft, transfer_out: ArrowUpRight, swap: Repeat, program: Cpu, unknown: HelpCircle };

function Activity({ address, network }: { address: string; network: "devnet" | "mainnet" }) {
  const t = useTranslations("scanner.wallet");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [pages, setPages] = useState<TxRes[]>([]);
  const [before, setBefore] = useState<string | null>(null);
  const { data, error, loading, refresh } = useApi<TxRes>(`/api/scanner/wallet/${address}/transactions?network=${network}${before ? `&before=${before}` : ""}`);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- pagination state resets when the scanned address or network changes
  useEffect(() => { setPages([]); setBefore(null); }, [address, network]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- accumulates fetched pages (external data) into the list
  useEffect(() => { if (data) setPages((p) => (p.some((x) => x.items[0]?.signature === data.items[0]?.signature) ? p : [...p, data])); }, [data]);
  const items = pages.flatMap((p) => p.items);

  if (error && !items.length) return <ErrorState message={error.message} onRetry={refresh} />;
  if (loading && !items.length) return <Skeleton className="h-80" />;
  if (!items.length) return <EmptyState title={t("noTx")} />;
  return (
    <Card>
      <ol className="divide-y divide-border">
        {items.map((tx) => {
          const Icon = KIND_ICON[tx.kind];
          return (
            <li key={tx.signature} className="flex gap-3 p-4" data-testid="wallet-tx" data-kind={tx.kind}>
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl border border-border", tx.kind === "transfer_in" ? "text-positive" : tx.kind === "transfer_out" ? "text-negative" : "text-fg-muted")}><Icon className="size-4" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{t(`kinds.${tx.kind}`)}</span>
                  {!tx.success && <Badge tone="negative">{t("failed")}</Badge>}
                  <span className="text-xs text-fg-subtle">{tx.blockTime ? timeAgo(tx.blockTime * 1000, locale) : "—"}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular" dir="ltr">
                  {Math.abs(tx.solChange) > 0 && <span className={tx.solChange > 0 ? "text-positive" : "text-negative"}>{tx.solChange > 0 ? "+" : ""}{formatNumber(tx.solChange / 1e9, locale, { maxFrac: 6 })} SOL</span>}
                  {tx.tokenChanges.map((c) => <span key={c.mint} className={c.change > 0 ? "text-positive" : "text-negative"}>{c.change > 0 ? "+" : ""}{formatNumber(c.change, locale, { compact: true })} <Link href={`/app/market/${c.mint}`} className="underline decoration-dotted">{shortAddress(c.mint)}</Link></span>)}
                </div>
                {tx.programs.length > 0 && <p className="mt-1 truncate text-[11px] text-fg-subtle">{t("programs")}: {tx.programs.map((p) => p.name ?? shortAddress(p.id)).join(" · ")}</p>}
              </div>
              <a href={explorerUrl("tx", tx.signature, network)} target="_blank" rel="noopener noreferrer" className="self-start rounded-md p-1.5 text-fg-subtle hover:bg-surface-2 hover:text-fg" aria-label={tc("openExplorer")}><ExternalLink className="size-3.5" aria-hidden /></a>
            </li>
          );
        })}
      </ol>
      {error ? <ErrorState className="m-3" message={error.message} onRetry={refresh} /> : pages[pages.length - 1]?.nextBefore && (
        <div className="border-t border-border p-3 text-center"><Button variant="ghost" size="sm" loading={loading} onClick={() => setBefore(pages[pages.length - 1].nextBefore)}>{t("loadMore")}</Button></div>
      )}
    </Card>
  );
}

function TrackButton({ address }: { address: string }) {
  const t = useTranslations("scanner.wallet");
  const tc = useTranslations("common");
  const { user } = useAuth();
  const { data, refresh } = useApi<{ wallets: { id: string; address: string; label: string }[] }>(user ? "/api/watched-wallets" : null);
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const existing = data?.wallets.find((w) => w.address === address);
  if (existing) {
    return <Button variant="secondary" size="sm" onClick={() => attempt(async () => { await api(`/api/watched-wallets/${existing.id}`, { method: "DELETE" }); void refresh(); })}><EyeOff /> {t("tracked")}: {existing.label}</Button>;
  }
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => (user ? setOpen(true) : toast.info(tc("signInRequired")))}><Eye /> {t("track")}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={t("labelPrompt")}>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={48} autoFocus />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button loading={busy} disabled={!label.trim()} onClick={async () => { setBusy(true); try { await api("/api/watched-wallets", { method: "POST", json: { address, label } }); setOpen(false); setLabel(""); void refresh(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } }}>{tc("save")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function WalletScanner() {
  const t = useTranslations("scanner.wallet");
  const tc = useTranslations("common");
  const locale = useLocale();
  const usd = useUsd();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { network: appNetwork } = useNetwork();
  const address = params.get("address");
  const [network, setNetwork] = useScanNetwork(params, appNetwork);
  const { data, error, loading, refresh } = useApi<WalletRes>(address ? `/api/scanner/wallet/${address}?network=${network}` : null, { refreshMs: 60_000 });

  const scan = (a: string) => router.replace(`${pathname}?address=${a}&network=${network}`);
  const changeNet = (n: "devnet" | "mainnet") => { setNetwork(n); if (address) router.replace(`${pathname}?address=${address}&network=${n}`); };

  const allocation = useMemo(() => {
    if (!data || data.pricing !== "ok") return [];
    const rows = [{ label: "SOL", value: data.solValueUsd ?? 0 }, ...data.holdings.filter((h) => h.valueUsd).map((h) => ({ label: h.symbol ?? shortAddress(h.mint), value: h.valueUsd! }))].filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
    const top = rows.slice(0, 6);
    const rest = rows.slice(6).reduce((s, r) => s + r.value, 0);
    return rest > 0 ? [...top, { label: tc("other"), value: rest }] : top;
  }, [data, tc]);

  const perDay = useMemo(() => {
    const times = data?.activity?.recentTimes ?? [];
    if (!times.length) return [];
    const buckets = new Map<string, number>();
    for (const tm of times) { const d = new Date(tm * 1000).toISOString().slice(0, 10); buckets.set(d, (buckets.get(d) ?? 0) + 1); }
    return [...buckets.entries()].sort().slice(-30).map(([label, value]) => ({ label: label.slice(5), value }));
  }, [data]);

  return (
    <div className="space-y-6">
      <ScanInput initial={address ?? ""} network={network} onNetwork={changeNet} onScan={scan} placeholder={t("placeholder")} busy={loading} label={t("scan")} />
      <p className="flex items-center gap-2 text-xs text-fg-subtle"><Lock className="size-3.5" />{t("privacy")}</p>

      {loading && !data && <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-80" /></div>}
      {error && <ErrorState message={error.message} onRetry={refresh} />}

      {data && address === data.address && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
          <Card>
            <CardContent className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
              <div><Address value={data.address} head={8} tail={8} href={explorerUrl("address", data.address, data.network)} className="text-sm" />
                <p className="mt-1 text-xs text-fg-subtle">{data.activity?.blockTime ? `${t("firstActivity")}: ${data.activity.exact ? "" : "≤ "}${new Date(data.activity.blockTime * 1000).toLocaleDateString(locale)}` : ""}</p></div>
              <TrackButton key={data.address} address={data.address} />
            </CardContent>
            <div className="grid grid-cols-2 gap-5 border-t border-border p-5 sm:grid-cols-4">
              <Stat label={t("totalValue")} value={<span dir="ltr">{data.totalValueUsd != null ? usd(data.totalValueUsd) : "—"}</span>} />
              <Stat label={t("solBalance")} value={<span dir="ltr">{formatNumber(data.sol, locale, { maxFrac: 4 })}</span>} sub={data.solValueUsd != null ? <span className="text-fg-muted" dir="ltr">{usd(data.solValueUsd)}</span> : null} />
              <Stat label={t("tokens")} value={formatNumber(data.holdings.filter((h) => !h.likelyNft).length, locale)} />
              <Stat label={t("nfts")} value={formatNumber(data.nftCount, locale)} />
            </div>
          </Card>

          {data.pricing === "devnet" && <Notice tone="warning">{t("pricingDevnet")}</Notice>}
          {data.pricing === "unavailable" && <Notice tone="warning">{t("pricingUnavailable")}</Notice>}
          {data.pricing === "ok" && data.unpricedCount > 0 && <Notice tone="neutral">{t("unpriced", { count: data.unpricedCount })}</Notice>}

          <Tabs defaultValue="holdings" className="space-y-4">
            <TabsList><TabsTrigger value="holdings">{t("holdings")}</TabsTrigger><TabsTrigger value="activity">{t("activity")}</TabsTrigger><TabsTrigger value="analytics">{t("analytics")}</TabsTrigger></TabsList>

            <TabsContent value="holdings">
              {data.holdings.length === 0 && data.sol === 0 ? <EmptyState title={t("empty", { network: data.network })} /> : (
                <Card className="overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[620px] text-sm" data-testid="wallet-holdings">
                      <caption className="sr-only">{t("holdings")}</caption>
                      <thead className="border-b border-border text-xs text-fg-subtle"><tr><th scope="col" className="px-5 py-3 text-start font-medium">{t("asset")}</th><th scope="col" className="px-3 py-3 text-end font-medium">{t("balance")}</th><th scope="col" className="px-3 py-3 text-end font-medium">{t("price")}</th><th scope="col" className="px-5 py-3 text-end font-medium">{t("value")}</th></tr></thead>
                      <tbody>
                        <tr className="border-b border-border"><td className="px-5 py-3"><div className="flex items-center gap-3"><TokenIcon symbol="SOL" size={28} /><span className="font-medium">SOL</span></div></td>
                          <td className="px-3 py-3 text-end tabular" dir="ltr">{formatNumber(data.sol, locale, { maxFrac: 6 })}</td><td className="px-3 py-3 text-end tabular" dir="ltr">{usd(data.solPriceUsd)}</td><td className="px-5 py-3 text-end tabular" dir="ltr">{usd(data.solValueUsd)}</td></tr>
                        {data.holdings.slice(0, 200).map((h) => (
                          <tr key={h.mint + h.program} className="border-b border-border last:border-0 hover:bg-surface-2/60">
                            <td className="px-5 py-3"><Link href={data.network === "mainnet" ? `/app/market/${h.mint}` : `/app/scanner/token?address=${h.mint}&network=devnet`} className="flex items-center gap-3">
                              <TokenIcon src={h.icon} symbol={h.symbol ?? "?"} size={28} />
                              <span className="min-w-0"><span className="block font-medium">{h.symbol ?? shortAddress(h.mint)}</span><span className="block text-xs text-fg-subtle">{h.name ?? shortAddress(h.mint, 6, 6)}{h.likelyNft && " · NFT"}{h.program === "TOKEN_2022" && " · Token-2022"}</span></span>
                            </Link></td>
                            <td className="px-3 py-3 text-end tabular" dir="ltr">{formatNumber(h.uiAmount, locale, { compact: h.uiAmount > 1e6 })}</td>
                            <td className="px-3 py-3 text-end tabular" dir="ltr">{usd(h.priceUsd)}</td>
                            <td className="px-5 py-3 text-end tabular" dir="ltr">{usd(h.valueUsd)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {data.nftCount > 0 && !data.nftProvider && <p className="border-t border-border px-5 py-3 text-xs text-fg-subtle">{t("nftNote")}</p>}
                </Card>
              )}
            </TabsContent>

            <TabsContent value="activity"><Activity address={data.address} network={data.network} /></TabsContent>

            <TabsContent value="analytics">
              <div className="grid gap-4 lg:grid-cols-2">
                <Card><CardHeader><CardTitle>{t("allocation")}</CardTitle></CardHeader><CardContent>{allocation.length ? <AllocationDonut data={allocation} /> : <p className="text-sm text-fg-muted">{data.pricing === "devnet" ? t("pricingDevnet") : tc("notAvailable")}</p>}</CardContent></Card>
                <Card><CardHeader><div><CardTitle>{t("frequency")}</CardTitle><p className="mt-1 text-xs text-fg-subtle">{t("perDay")}</p></div></CardHeader><CardContent>{perDay.length ? <BarSeries data={perDay} /> : <p className="text-sm text-fg-muted">{tc("notAvailable")}</p>}</CardContent></Card>
              </div>
            </TabsContent>
          </Tabs>
        </motion.div>
      )}
    </div>
  );
}
