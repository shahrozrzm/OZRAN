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
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { useNetwork } from "@/components/providers/network-provider";
import { MainnetClosed } from "@/components/shell/mainnet-closed";
import { isServiceOpen } from "@/lib/mainnet-services";
import { TokenSelect, type TradeToken } from "./token-select";
import { SOL, USDC } from "./swap-form";
import { verifyCancelTx, verifyOrderTx } from "@/lib/client/verify-server-tx";
import { useTokenBalance } from "./use-balance";
import { api } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-fetch";
import { parseAmount } from "@/lib/solana/token-builder";
import { explorerUrl } from "@/lib/solana/constants";
import { fromBaseUnits, shortAddress, timeAgo } from "@/lib/utils";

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
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"active" | "history">("active");
  const bal = useTokenBalance(sell.mint);
  const owner = wallet.publicKey?.toBase58();
  const mine = useMyWallet().address;
  const orders = useApi<{ orders: Order[] }>(mine && network === "mainnet" ? `/api/trade/limit/orders?wallet=${mine}&status=${tab}` : null, { refreshMs: 30_000 });

  // Market reference price from a live 1-unit quote (shown as context, never used as the order price).
  useEffect(() => {
    if (network !== "mainnet") return;
    const one = (10n ** BigInt(sell.decimals)).toString();
    api<{ quote: { outAmount: string } }>(`/api/trade/quote?inputMint=${sell.mint}&outputMint=${buy.mint}&amount=${one}&slippageBps=50`)
      .then((r) => setMarket(Number(fromBaseUnits(r.quote.outAmount, buy.decimals)))).catch(() => setMarket(null));
  }, [sell, buy, network]);

  const making = parseAmount(amount || "0", sell.decimals);
  const totalStr = amount && price && Number(price) > 0 ? (Number(amount) * Number(price)).toFixed(buy.decimals) : "";
  const taking = totalStr ? parseAmount(totalStr, buy.decimals) : null;
  const valid = !!making && making > 0n && !!taking && taking > 0n;
  const insufficient = valid && bal.balance != null && making! > bal.balance;
  const diff = market && Number(price) > 0 ? ((Number(price) - market) / market) * 100 : null;

  async function signAndExecute(b64: string, requestId: string, kind: "create" | "cancel", order?: string) {
    if (!wallet.signTransaction) throw new Error(t("walletCannotSign"));
    // Checked in this browser before signing: only Jupiter's limit program, and no more than the amount entered leaves the wallet.
    const vtx = kind === "create"
      ? await verifyOrderTx(connection, { b64, wallet: owner!, kind: "limit", inputMint: sell.mint, amount: making! })
      : await verifyCancelTx(connection, { b64, wallet: owner!, kind: "limit" });
    const signed = await wallet.signTransaction(vtx);
    const bytes = signed.serialize();
    let bin = ""; for (const x of bytes) bin += String.fromCharCode(x);
    return api<{ signature: string }>("/api/trade/limit/execute", { method: "POST", json: { signedTransaction: btoa(bin), requestId, kind, order } });
  }

  async function place() {
    if (!owner || !valid) return;
    setBusy(true);
    try {
      const r = await api<{ order: string; transaction: string; requestId: string }>("/api/trade/limit/create", { method: "POST", json: { wallet: owner, inputMint: sell.mint, outputMint: buy.mint, makingAmount: making!.toString(), takingAmount: taking!.toString(), expiresInHours: Number(expiry) || undefined } });
      const { signature } = await signAndExecute(r.transaction, r.requestId, "create", r.order);
      toast.success(t("orderPlaced"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", signature, "mainnet"), "_blank") } });
      setAmount(""); void orders.refresh(); void bal.refresh();
    } catch (e) {
      toast.error(txText(e));
    } finally { setBusy(false); }
  }

  async function cancel(o: Order) {
    if (!owner) return;
    try {
      const r = await api<{ transaction: string; requestId: string }>("/api/trade/limit/cancel", { method: "POST", json: { wallet: owner, order: o.orderKey } });
      await signAndExecute(r.transaction, r.requestId, "cancel", o.orderKey);
      toast.success(t("orderCancelled")); void orders.refresh();
    } catch (e) { toast.error(txText(e)); }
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
          <div className="flex items-end gap-2">
            <Field label={t("sell")} htmlFor="lo-amt" className="flex-1" hint={bal.balance != null ? `${t("balance")}: ${fromBaseUnits(bal.balance, sell.decimals)}` : undefined}>
              <Input id="lo-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" className="tabular" />
            </Field>
            <div className="pb-6"><TokenSelect value={sell} exclude={buy.mint} onChange={setSell} /></div>
          </div>
          <div className="flex items-end gap-2">
            <Field label={t("limitPrice", { buy: buy.symbol, sell: sell.symbol })} htmlFor="lo-price" className="flex-1" hint={market ? `${t("marketRef")}: ${market.toLocaleString(locale, { maximumSignificantDigits: 6 })}` : undefined}>
              <Input id="lo-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))} placeholder={market ? String(Number(market.toPrecision(6))) : "0"} className="tabular" />
            </Field>
            <div className="pb-6"><TokenSelect value={buy} exclude={sell.mint} onChange={setBuy} /></div>
          </div>
          {market && <div className="flex gap-2">{[0, 2, 5, 10].map((p) => <Button key={p} size="sm" variant="secondary" onClick={() => setPrice(String(Number((market * (1 + p / 100)).toPrecision(8))))}>{p === 0 ? t("atMarket") : `+${p}%`}</Button>)}</div>}
          {diff != null && Math.abs(diff) > 0.01 && <p className={`text-xs ${diff < 0 ? "text-warning" : "text-fg-muted"}`}>{diff < 0 ? t("belowMarket", { pct: Math.abs(diff).toFixed(2) }) : t("aboveMarket", { pct: diff.toFixed(2) })}</p>}
          <Field label={t("expiry")} htmlFor="lo-exp">
            <Select id="lo-exp" value={expiry} onChange={(e) => setExpiry(e.target.value)}>
              <option value="0">{t("never")}</option><option value="24">24h</option><option value="168">7d</option><option value="720">30d</option>
            </Select>
          </Field>
          <div className="rounded-xl border border-border p-3 text-sm">
            <div className="flex justify-between"><span className="text-fg-muted">{t("youReceiveIfFilled")}</span><span className="tabular">{totalStr ? `${Number(totalStr).toLocaleString(locale, { maximumFractionDigits: 6 })} ${buy.symbol}` : "—"}</span></div>
          </div>
          {!owner ? <WalletButton fullWidth /> : <Button variant="metal" size="lg" disabled={!valid || insufficient} loading={busy} onClick={place}>{insufficient ? t("insufficient", { symbol: sell.symbol }) : t("placeOrder")}</Button>}
          <p className="text-[11px] leading-relaxed text-fg-subtle">{t("limitNote")}</p>
        </div>
      </Card>}

      <Card>
        <CardHeader>
          <CardTitle>{t("orders")}</CardTitle>
          <Tabs value={tab} onValueChange={(v) => setTab(v as "active" | "history")}><TabsList><TabsTrigger value="active">{t("open")}</TabsTrigger><TabsTrigger value="history">{t("pastOrders")}</TabsTrigger></TabsList></Tabs>
        </CardHeader>
        {!mine ? <div className="p-5"><EmptyState title={tc("walletRequired")} /></div> : orders.error ? <div className="p-5"><ErrorState message={orders.error.message} onRetry={orders.refresh} /></div> : !orders.data ? <div className="p-5"><Skeleton className="h-40" /></div> : !orders.data.orders.length ? <div className="p-5"><EmptyState title={tab === "active" ? t("noOpenOrders") : t("noPastOrders")} /></div> : (
          <div className="divide-y divide-border">
            {tab === "active" && !owner && <div className="px-5 py-3" data-testid="orders-connect"><WalletButton /></div>}
            {orders.data.orders.map((o) => {
              const p = ratio(o.makingAmount, o.takingAmount);
              return (
                <div key={o.orderKey} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium tabular">{Number(o.makingAmount).toLocaleString(locale)} {shortAddress(o.inputMint, 3, 3)} → {Number(o.takingAmount).toLocaleString(locale)} {shortAddress(o.outputMint, 3, 3)}</p>
                    <p className="text-xs text-fg-muted">{p != null && `${t("price")}: ${p.toLocaleString(locale, { maximumSignificantDigits: 6 })} · `}{timeAgo(o.createdAt, locale)}{o.expiredAt && ` · ${t("expires")} ${new Date(o.expiredAt).toLocaleDateString(locale)}`}</p>
                  </div>
                  <Badge tone={o.status === "Completed" ? "positive" : o.status === "Cancelled" ? "neutral" : "signal"}>{o.status === "Completed" ? td("statusDone") : o.status === "Cancelled" ? td("statusCancelled") : o.status === "Open" ? t("open") : o.status}</Badge>
                  {(o.closeTx || o.openTx) && <a href={explorerUrl("tx", (o.closeTx || o.openTx)!, "mainnet")} target="_blank" rel="noreferrer" className="text-fg-subtle hover:text-accent" aria-label={t("view")}><ExternalLink className="size-4" /></a>}
                  {tab === "active" && owner && <Button size="sm" variant="ghost" onClick={() => cancel(o)}><X /> {tc("cancel")}</Button>}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
