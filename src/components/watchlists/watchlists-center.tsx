"use client";
import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus, Star, Trash2, Wallet, ScanSearch } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Address, EmptyState, ErrorState, Notice, Skeleton, Tabs, TabsList, TabsTrigger } from "@/components/ui/misc";
import { MarketTable } from "@/components/market/market-table";
import { formatNumber } from "@/lib/utils";
import { useApi } from "@/lib/client/use-fetch";
import { useMarketBatch } from "@/lib/client/use-market-batch";
import { api } from "@/lib/client/api";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { PriceAlertsCard } from "@/components/alerts/price-alerts";

type List = { id: string; name: string; items: { assetId: string; createdAt: string }[] };
type Watched = { id: string; address: string; label: string; createdAt: string };

function NameDialog({ open, onOpenChange, title, onSubmit, placeholder }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; placeholder?: string; onSubmit: (v: string) => Promise<void> }) {
  const tc = useTranslations("common");
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (busy) return; onOpenChange(o); if (!o) setV(""); }}>
      <DialogContent title={title}>
        <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await onSubmit(v.trim()); setV(""); onOpenChange(false); } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); } }}>
          <Input value={v} onChange={(e) => setV(e.target.value)} maxLength={48} placeholder={placeholder} autoFocus />
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>{tc("cancel")}</Button>
            <Button type="submit" loading={busy} disabled={!v.trim()}>{tc("save")}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TokenLists() {
  const t = useTranslations("watchlists");
  const locale = useLocale();
  const tc = useTranslations("common");
  const { data, error, loading, refresh, setData } = useApi<{ lists: List[] }>("/api/watchlists");
  const confirm = useConfirm();
  const [active, setActive] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);
  const [mint, setMint] = useState("");
  const list = data?.lists.find((l) => l.id === active) ?? data?.lists[0];
  const ids = useMemo(() => list?.items.map((i) => i.assetId) ?? [], [list]);
  const market = useMarketBatch(ids);

  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (loading && !data) return <Skeleton className="h-72" />;
  if (!data || !list) return null;

  const remove = async (assetId: string) => {
    setData({ lists: data.lists.map((l) => (l.id === list.id ? { ...l, items: l.items.filter((i) => i.assetId !== assetId) } : l)) });
    try { await api(`/api/watchlists/${list.id}/items?assetId=${encodeURIComponent(assetId)}`, { method: "DELETE" }); } catch (e) { toast.error((e as Error).message); void refresh(); }
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = mint.trim();
    if (!isValidSolanaAddress(v)) return toast.error(tc("invalidAddress"));
    setAdding(true);
    try { await api(`/api/watchlists/${list.id}/items`, { method: "POST", json: { assetId: v } }); setMint(""); void refresh(); } catch (err) { toast.error((err as Error).message); } finally { setAdding(false); }
  };

  return (
    <section aria-labelledby="wl-tokens">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="wl-tokens" className="font-display text-lg font-semibold">{t("tokenLists")}</h2>
        <Button size="sm" variant="secondary" onClick={() => setCreating(true)}><Plus /> {t("newList")}</Button>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={list.id} onValueChange={setActive}>
          <TabsList className="flex-wrap">
            {data.lists.map((l) => (
              <TabsTrigger key={l.id} value={l.id}>{l.name === "Favorites" ? <><Star className="size-3.5" /> {t("favorites")}</> : l.name} <span className="ms-1 text-fg-subtle">{formatNumber(l.items.length, locale)}</span></TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {list.name !== "Favorites" && (
          <Button size="sm" variant="ghost" onClick={async () => {
            if (!(await confirm({ text: t("deleteListConfirm", { name: list.name }), action: t("deleteList"), danger: true }))) return;
            try { await api(`/api/watchlists/${list.id}`, { method: "DELETE" }); setActive(null); void refresh(); } catch (e) { toast.error((e as Error).message); }
          }}><Trash2 /> {t("deleteList")}</Button>
        )}
      </div>
      <form onSubmit={add} className="mb-4 flex gap-2">
        <Input value={mint} onChange={(e) => setMint(e.target.value)} placeholder={t("addPlaceholder")} className="font-mono text-sm" aria-label={t("addPlaceholder")} />
        <Button type="submit" variant="secondary" loading={adding} disabled={!mint.trim()}><Plus /> {tc("add")}</Button>
      </form>
      {!ids.length ? (
        <EmptyState icon={<Star className="size-5" />} title={t("emptyList")} description={t("emptyListDesc")} action={<Button asChild variant="secondary"><Link href="/app/market">{t("browseMarkets")}</Link></Button>} />
      ) : (
        <>
          {market.error && <ErrorState className="mb-3" message={market.error.message} onRetry={market.refresh} />}
          <MarketTable items={market.items} loading={market.loading && !market.items} rows={Math.min(ids.length, 8)} favorites={new Set(ids)} onToggleFavorite={remove} />
          {market.missing.length > 0 && (
            <Card className="mt-3 p-4">
              <p className="mb-2 text-sm text-fg-muted">{t("noMarketData")}</p>
              <ul className="space-y-1.5">
                {market.missing.map((m) => (
                  <li key={m} className="flex items-center justify-between gap-3 text-sm">
                    <Link href={m.startsWith("cg:") ? `/app/market/${encodeURIComponent(m)}` : `/app/scanner/token?address=${m}`} className="font-mono hover:text-accent">{m.startsWith("cg:") ? m : `${m.slice(0, 6)}…${m.slice(-6)}`}</Link>
                    <Button size="sm" variant="ghost" onClick={() => remove(m)} aria-label={tc("remove")}><Trash2 /></Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
      <NameDialog open={creating} onOpenChange={setCreating} title={t("newList")} placeholder={t("listName")}
        onSubmit={async (name) => { const r = await api<{ list: List }>("/api/watchlists", { method: "POST", json: { name } }); await refresh(); setActive(r.list.id); }} />
    </section>
  );
}

function WatchedWallets() {
  const t = useTranslations("watchlists");
  const tc = useTranslations("common");
  const { data, error, loading, refresh } = useApi<{ wallets: Watched[] }>("/api/watched-wallets");
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [adding, setAdding] = useState(false);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidSolanaAddress(address.trim())) return toast.error(tc("invalidAddress"));
    setAdding(true);
    try { await api("/api/watched-wallets", { method: "POST", json: { address: address.trim(), label: label.trim() } }); setAddress(""); setLabel(""); void refresh(); } catch (err) { toast.error((err as Error).message); } finally { setAdding(false); }
  };
  return (
    <section aria-labelledby="wl-wallets" className="mt-10">
      <h2 id="wl-wallets" className="mb-1 font-display text-lg font-semibold">{t("wallets")}</h2>
      <p className="mb-4 text-sm text-fg-muted">{t("walletsDesc")}</p>
      <form onSubmit={add} className="mb-4 grid gap-2 sm:grid-cols-[1fr_220px_auto]">
        <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder={t("walletAddress")} aria-label={t("walletAddress")} className="font-mono text-sm" />
        <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("walletLabel")} aria-label={t("walletLabel")} maxLength={48} />
        <Button type="submit" variant="secondary" loading={adding} disabled={!address.trim() || !label.trim()}><Plus /> {tc("add")}</Button>
      </form>
      {error ? <ErrorState message={error.message} onRetry={refresh} /> : loading && !data ? <Skeleton className="h-32" /> : !data?.wallets.length ? (
        <EmptyState icon={<Wallet className="size-5" />} title={t("noWallets")} description={t("noWalletsDesc")} />
      ) : (
        <Card className="divide-y divide-border">
          {data.wallets.map((w) => (
            <div key={w.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{w.label}</p>
                <Address value={w.address} head={6} tail={6} className="text-xs text-fg-muted" />
              </div>
              <Button asChild size="sm" variant="secondary"><Link href={`/app/scanner/wallet?address=${w.address}`}><ScanSearch /> {t("scan")}</Link></Button>
              <Button size="sm" variant="ghost" aria-label={tc("remove")} onClick={async () => { await api(`/api/watched-wallets/${w.id}`, { method: "DELETE" }).catch((e) => toast.error(e.message)); void refresh(); }}><Trash2 /></Button>
            </div>
          ))}
        </Card>
      )}
      <Notice className="mt-4" tone="neutral">{t("walletsNote")}</Notice>
    </section>
  );
}

export function WatchlistsCenter() {
  return (<><TokenLists /><PriceAlertsCard /><WatchedWallets /></>);
}
