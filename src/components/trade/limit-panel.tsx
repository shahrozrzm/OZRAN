"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { toast } from "sonner";
import { ExternalLink, X } from "lucide-react";
import { useTxText } from "@/components/shell/use-tx-text";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton, Tabs, TabsList, TabsTrigger } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { useNetwork } from "@/components/providers/network-provider";
import { MainnetClosed } from "@/components/shell/mainnet-closed";
import { isServiceOpen } from "@/lib/mainnet-services";
import { TokenSelect, type TradeToken } from "./token-select";
import { SOL, USDC } from "./swap-form";
import { verifyCancelTx, verifyOrderTx } from "@/lib/client/verify-server-tx";
import { useTokenBalance } from "./use-balance";
import { api, ClientApiError } from "@/lib/client/api";
import { outcomeUnknown, TX_UNCONFIRMED } from "@/lib/client/tx-errors";
import { orderTotal, plainNumber } from "@/lib/number-input";
import { LOSS_NEEDS_YES_PCT, referencePrice } from "@/lib/trade/reference-price";
import { useApi } from "@/lib/client/use-fetch";
import { isIdle, onResume } from "@/lib/client/activity";
import { parseAmount } from "@/lib/solana/token-builder";
import { explorerUrl } from "@/lib/solana/constants";
import { fromBaseUnits, timeAgo } from "@/lib/utils";
import { OrderPager, orderToken, type OrderTokens } from "./order-list-parts";

type Order = { orderKey: string; inputMint: string; outputMint: string; makingAmount: string; takingAmount: string; remainingMakingAmount: string; expiredAt: string | null; createdAt: string; status: string; openTx?: string; closeTx?: string };

/** Divide two decimal strings into a display price without float drift on the inputs. */
const ratio = (a: string, b: string) => { const x = Number(a), y = Number(b); return x > 0 && y > 0 ? y / x : null; };

export function LimitPanel() {
  const t = useTranslations("trade");
  const txText = useTxText();
  const td = useTranslations("trade.dca");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { network, setNetwork } = useNetwork();
  const open = isServiceOpen("limit-orders");
  const wallet = useWallet();
  const { connection } = useConnection();
  const [sell, setSell] = useState<TradeToken>(SOL);
  const [buy, setBuy] = useState<TradeToken>(USDC);
  const [amount, setAmount] = useState("");
  const [price, setPrice] = useState("");
  const [expiry, setExpiry] = useState("0");
  const [market, setMarket] = useState<number | null>(null);
  const [noMarket, setNoMarket] = useState(false); // asked, and there was no answer to compare with
  const [lossYes, setLossYes] = useState<string | null>(null); // the pair and price the person said yes to
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [tab, setTab] = useState<"active" | "history">("active");
  const [page, setPage] = useState(1);
  const bal = useTokenBalance(sell.mint);
  const owner = wallet.publicKey?.toBase58();
  const mine = useMyWallet().address;
  const orders = useApi<{ orders: Order[]; totalPages?: number; tokens?: OrderTokens }>(mine && network === "mainnet" ? `/api/trade/limit/orders?wallet=${mine}&status=${tab}&page=${page}` : null, { refreshMs: 30_000 });

  // Market reference price from live quotes: shown, and offered by the buttons below the price.
  useEffect(() => {
    let live = true; // a late answer for the pair before must not become this pair's market price
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the reference belongs to one pair
    setMarket(null); setNoMarket(false);
    if (network !== "mainnet") return;
    let readAt = 0;
    // A price of some minutes ago guards better than none; an older one is not called the market price any more.
    const lost = () => { if (live && Date.now() - readAt > 5 * 60_000) { setMarket(null); setNoMarket(true); } };
    const read = () => referencePrice(async (amount) => {
      if (!live) throw new Error("another pair");
      try {
        return BigInt((await api<{ quote: { outAmount: string } }>(`/api/trade/quote?inputMint=${sell.mint}&outputMint=${buy.mint}&amount=${amount}&slippageBps=50`)).quote.outAmount);
      } catch (e) {
        if (e instanceof ClientApiError && e.status === 422) return null; // too little to be routed
        throw e;
      }
    }, sell.decimals, buy.decimals)
      .then((p) => { if (p !== null && live) { readAt = Date.now(); setMarket(p); setNoMarket(false); } else lost(); })
      .catch(lost);
    void read();
    // A price is only a guard while it is fresh: the warning below the market and the buttons work from it (BUG-137).
    const every = setInterval(() => { if (document.visibilityState === "visible" && !isIdle()) void read(); }, 60_000);
    const off = onResume(() => void read());
    return () => { live = false; clearInterval(every); off(); };
  }, [sell, buy, network]);

  const making = parseAmount(amount || "0", sell.decimals);
  const taking = making && making > 0n ? orderTotal(making, price, sell.decimals, buy.decimals) : null;
  const totalStr = taking ? fromBaseUnits(taking, buy.decimals) : "";
  const valid = !!making && making > 0n && !!taking && taking > 0n;
  const insufficient = valid && bal.balance != null && making! > bal.balance;
  const diff = market && Number(price) > 0 ? ((Number(price) - market) / market) * 100 : null;
  // Far below the market is a loss, often a slip of the finger: it needs its own yes, like a high price impact in a swap (BUG-126).
  const lossKey = `${sell.mint}:${buy.mint}:${price}`;
  const bigLoss = diff != null && diff < -LOSS_NEEDS_YES_PCT;
  const lossOk = !bigLoss || lossYes === lossKey;

  async function signAndExecute(b64: string, requestId: string, kind: "create" | "cancel", order?: string) {
    if (!wallet.signTransaction) throw new Error(t("walletCannotSign"));
    // Checked in this browser before signing: only Jupiter's limit program, no more than the amount entered, and an order at the price entered.
    const vtx = kind === "create"
      ? await verifyOrderTx(connection, b64, { kind: "limit", wallet: owner!, inputMint: sell.mint, outputMint: buy.mint, making: making!, taking: taking!, expires: Number(expiry) > 0 })
      : await verifyCancelTx(connection, { b64, wallet: owner!, kind: "limit" });
    const signed = await wallet.signTransaction(vtx);
    const bytes = signed.serialize();
    let bin = ""; for (const x of bytes) bin += String.fromCharCode(x);
    return api<{ signature: string }>("/api/trade/limit/execute", { method: "POST", json: { signedTransaction: btoa(bin), requestId, kind, order } });
  }

  async function place() {
    if (!owner || !valid || !lossOk) return;
    setBusy(true);
    let signed = false;
    try {
      const r = await api<{ order: string; transaction: string; requestId: string }>("/api/trade/limit/create", { method: "POST", json: { wallet: owner, inputMint: sell.mint, outputMint: buy.mint, makingAmount: making!.toString(), takingAmount: taking!.toString(), expiresInHours: Number(expiry) || undefined } });
      signed = true;
      const { signature } = await signAndExecute(r.transaction, r.requestId, "create", r.order);
      toast.success(t("orderPlaced"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", signature, "mainnet"), "_blank", "noopener") } });
      setAmount(""); void orders.refresh(); void bal.refresh();
    } catch (e) {
      if (signed && outcomeUnknown(e)) { setAmount(""); void orders.refresh(); void bal.refresh(); toast.warning(txText(TX_UNCONFIRMED), { duration: 12_000 }); return; }
      toast.error(txText(e));
    } finally { setBusy(false); }
  }

  async function cancel(o: Order) {
    if (!owner || cancelling) return;
    setCancelling(o.orderKey);
    let built = false;
    try {
      const r = await api<{ transaction: string; requestId: string }>("/api/trade/limit/cancel", { method: "POST", json: { wallet: owner, order: o.orderKey } });
      built = true;
      await signAndExecute(r.transaction, r.requestId, "cancel", o.orderKey);
      toast.success(t("orderCancelled")); void orders.refresh(); void bal.refresh();
    } catch (e) {
      if (built && outcomeUnknown(e)) { void orders.refresh(); void bal.refresh(); toast.warning(txText(TX_UNCONFIRMED), { duration: 12_000 }); return; }
      toast.error(txText(e));
    } finally { setCancelling(null); }
  }

  if (network !== "mainnet") {
    return (
      <Card className="mx-auto max-w-lg p-6">
        <Notice tone="signal" title={t("mainnetOnlyTitle")}>{t("mainnetOnly")}</Notice>
        {open && <Button className="mt-4 w-full" variant="secondary" onClick={() => setNetwork("mainnet")}>{t("switchMainnet")}</Button>}
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[420px_1fr]">
      {/* Closed: no new order, but the ones already placed stay listed and can be cancelled. */}
      {!open ? <MainnetClosed /> : <Card className="p-5">
        <h2 className="mb-4 font-display text-lg font-semibold">{t("newLimit")}</h2>
        <div className="grid gap-4">
          <div className="flex items-start gap-2">
            <Field label={t("sell")} htmlFor="lo-amt" className="flex-1" hint={bal.balance != null ? `${t("balance")}: ${fromBaseUnits(bal.balance, sell.decimals)}` : undefined}>
              <Input id="lo-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" className="tabular" />
            </Field>
            <div className="pt-[22px]"><TokenSelect value={sell} exclude={buy.mint} onChange={(tk) => { setSell(tk); setPrice(""); }} /></div>
          </div>
          <div className="flex items-start gap-2">
            <Field label={t("limitPrice", { buy: buy.symbol, sell: sell.symbol })} htmlFor="lo-price" className="flex-1" hint={market ? `${t("marketRef")}: ${market.toLocaleString(locale, { maximumSignificantDigits: 6 })}` : undefined}>
              <Input id="lo-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))} placeholder={market ? plainNumber(market, 6) : "0"} className="tabular" />
            </Field>
            <div className="pt-[22px]"><TokenSelect value={buy} exclude={sell.mint} onChange={(tk) => { setBuy(tk); setPrice(""); }} /></div>
          </div>
          {market && <div className="flex gap-2">{[0, 2, 5, 10].map((p) => <Button key={p} size="sm" variant="secondary" onClick={() => setPrice(plainNumber(market * (1 + p / 100), 8))}>{p === 0 ? t("atMarket") : (p / 100).toLocaleString(locale, { style: "percent", signDisplay: "always" })}</Button>)}</div>}
          {diff != null && Math.abs(diff) > 0.01 && <p className={`text-xs ${diff < 0 ? "text-warning" : "text-fg-muted"}`}>{diff < 0 ? t("belowMarket", { pct: Math.abs(diff).toFixed(2) }) : t("aboveMarket", { pct: diff.toFixed(2) })}</p>}
          {bigLoss && <label className="flex items-start gap-2 text-sm text-negative"><input type="checkbox" checked={lossYes === lossKey} onChange={(e) => setLossYes(e.target.checked ? lossKey : null)} className="mt-0.5" data-testid="limit-loss-yes" />{t("lossAck", { pct: Math.abs(diff!).toFixed(2) })}</label>}
          {noMarket && Number(price) > 0 && <Notice tone="warning" className="text-xs">{t("noMarketPrice")}</Notice>}
          {!buy.verified && <Notice tone="warning">{t("unverifiedWarning")}</Notice>}
          <Field label={t("expiry")} htmlFor="lo-exp">
            <Select id="lo-exp" value={expiry} onChange={(e) => setExpiry(e.target.value)}>
              <option value="0">{t("never")}</option>{[1, 7, 30].map((d) => <option key={d} value={d * 24}>{new Intl.NumberFormat(locale, { style: "unit", unit: "day", unitDisplay: "long" }).format(d)}</option>)}
            </Select>
          </Field>
          <div className="rounded-xl border border-border p-3 text-sm">
            <div className="flex justify-between"><span className="text-fg-muted">{t("youReceiveIfFilled")}</span><span className="tabular">{totalStr ? `${Number(totalStr).toLocaleString(locale, { maximumFractionDigits: 6 })} ${buy.symbol}` : "—"}</span></div>
          </div>
          {owner && <StillNeeded items={[[!making, tc("amount")], [!(Number(price) > 0), t("limitPrice", { buy: buy.symbol, sell: sell.symbol })]]} />}
          {!owner ? <WalletButton fullWidth /> : <Button variant="metal" size="lg" disabled={!valid || insufficient || !lossOk} loading={busy} onClick={place}>{insufficient ? t("insufficient", { symbol: sell.symbol }) : t("placeOrder")}</Button>}
          <p className="text-[11px] leading-relaxed text-fg-subtle">{t("limitNote")}</p>
        </div>
      </Card>}

      <Card>
        <CardHeader>
          <CardTitle>{t("orders")}</CardTitle>
          <Tabs value={tab} onValueChange={(v) => { setTab(v as "active" | "history"); setPage(1); }}><TabsList><TabsTrigger value="active">{t("open")}</TabsTrigger><TabsTrigger value="history">{t("pastOrders")}</TabsTrigger></TabsList></Tabs>
        </CardHeader>
        {!mine ? <div className="p-5"><EmptyState title={tc("walletRequired")} /></div> : orders.error ? <div className="p-5"><ErrorState message={orders.error.message} onRetry={orders.refresh} /></div> : !orders.data ? <div className="p-5"><Skeleton className="h-40" /></div> : !orders.data.orders.length ? <div className="p-5"><EmptyState title={tab === "active" ? t("noOpenOrders") : t("noPastOrders")} /></div> : (
          <div className="divide-y divide-border">
            {tab === "active" && !owner && <div className="px-5 py-3" data-testid="orders-connect"><WalletButton /></div>}
            {orders.data.orders.map((o) => {
              const p = ratio(o.makingAmount, o.takingAmount);
              return (
                <div key={o.orderKey} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium tabular">{Number(o.makingAmount).toLocaleString(locale)} <bdi>{orderToken(o.inputMint, orders.data?.tokens)}</bdi> → {Number(o.takingAmount).toLocaleString(locale)} <bdi>{orderToken(o.outputMint, orders.data?.tokens)}</bdi></p>
                    <p className="text-xs text-fg-muted">{p != null && `${t("price")}: ${p.toLocaleString(locale, { maximumSignificantDigits: 6 })} · `}{timeAgo(o.createdAt, locale)}{o.expiredAt && ` · ${t("expires")} ${new Date(o.expiredAt).toLocaleDateString(locale)}`}</p>
                  </div>
                  <Badge tone={o.status === "Completed" ? "positive" : o.status === "Cancelled" ? "neutral" : "signal"}>{o.status === "Completed" ? td("statusDone") : o.status === "Cancelled" ? td("statusCancelled") : o.status === "Open" ? t("open") : o.status}</Badge>
                  {(o.closeTx || o.openTx) && <a href={explorerUrl("tx", (o.closeTx || o.openTx)!, "mainnet")} target="_blank" rel="noreferrer" className="text-fg-subtle hover:text-accent" aria-label={t("view")}><ExternalLink className="size-4" /></a>}
                  {tab === "active" && owner && <Button size="sm" variant="ghost" loading={cancelling === o.orderKey} disabled={!!cancelling || orders.loading} onClick={() => cancel(o)}><X /> {tc("cancel")}</Button>}
                </div>
              );
            })}
          </div>
        )}
        {mine && <OrderPager page={page} pages={orders.data?.totalPages ?? 1} onPage={setPage} busy={orders.loading} />}
      </Card>
    </div>
  );
}
