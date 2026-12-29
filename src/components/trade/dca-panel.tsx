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
import { EmptyState, ErrorState, Notice, Progress, Skeleton, Tabs, TabsList, TabsTrigger } from "@/components/ui/misc";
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
import { api } from "@/lib/client/api";
import { outcomeUnknown, TX_UNCONFIRMED } from "@/lib/client/tx-errors";
import { useApi } from "@/lib/client/use-fetch";
import { parseAmount } from "@/lib/solana/token-builder";
import { explorerUrl } from "@/lib/solana/constants";
import { fromBaseUnits, timeAgo } from "@/lib/utils";
import { OrderPager, orderToken, type OrderTokens } from "./order-list-parts";

type Order = { orderKey: string; inputMint: string; outputMint: string; inDeposited?: string; inUsed?: string; outReceived?: string; inAmountPerCycle?: string; cycleFrequency?: string | number; createdAt: string; openTx?: string; closeTx?: string; userClosed?: boolean };

const INTERVALS = [{ s: 3600, k: "hourly" }, { s: 86_400, k: "daily" }, { s: 604_800, k: "weekly" }] as const;
/** Jupiter's own minimum per buy; it rejects smaller orders, this only warns earlier. */
const MIN_USD_PER_ORDER = 50;

/** Recurring buys (DCA) through Jupiter's on-chain program. The user signs create and cancel; OZRAN never holds the funds. */
export function DcaPanel() {
  const t = useTranslations("trade.dca");
  const tt = useTranslations("trade");
  const txText = useTxText();
  const tc = useTranslations("common");
  const locale = useLocale();
  const { network, setNetwork } = useNetwork();
  const open = isServiceOpen("recurring-buys");
  const wallet = useWallet();
  const { connection } = useConnection();
  const [sell, setSell] = useState<TradeToken>(USDC);
  const [buy, setBuy] = useState<TradeToken>(SOL);
  const [amount, setAmount] = useState("");
  const [count, setCount] = useState("4");
  const [interval, setIntervalSec] = useState(86_400);
  const [perUsd, setPerUsd] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [tab, setTab] = useState<"active" | "history">("active");
  const [page, setPage] = useState(1);
  const bal = useTokenBalance(sell.mint);
  const owner = wallet.publicKey?.toBase58();
  const mine = useMyWallet().address;
  const orders = useApi<{ orders: Order[]; totalPages?: number; tokens?: OrderTokens }>(mine && network === "mainnet" ? `/api/trade/dca/orders?wallet=${mine}&status=${tab}&page=${page}` : null, { refreshMs: 30_000 });

  const total = parseAmount(amount || "0", sell.decimals);
  const n = Math.floor(Number(count));
  const validCount = Number.isInteger(n) && n >= 2 && n <= 100;
  const per = total && validCount ? total / BigInt(n) : null;
  const insufficient = !!total && bal.balance != null && total > bal.balance;

  // USD value of one buy, from a live quote (USDC is taken at face value). Shown as a guide; Jupiter enforces the minimum.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mirror a live quote for the current per-buy amount
    if (!per || per <= 0n || network !== "mainnet") { setPerUsd(null); return; }
    if (sell.mint === USDC.mint) { setPerUsd(Number(fromBaseUnits(per, USDC.decimals))); return; }
    let live = true;
    const id = setTimeout(() => {
      api<{ quote: { outAmount: string } }>(`/api/trade/quote?inputMint=${sell.mint}&outputMint=${USDC.mint}&amount=${per}&slippageBps=50`)
        .then((r) => live && setPerUsd(Number(fromBaseUnits(r.quote.outAmount, USDC.decimals)))).catch(() => live && setPerUsd(null));
    }, 400);
    return () => { live = false; clearTimeout(id); };
  }, [per, sell, network]);

  const tooSmall = perUsd != null && perUsd < MIN_USD_PER_ORDER;
  const valid = !!total && total > 0n && validCount && !!per && per > 0n && !insufficient && !tooSmall;

  async function signAndExecute(b64: string, requestId: string, kind: "create" | "cancel", order?: string) {
    if (!wallet.signTransaction) throw new Error(tt("walletCannotSign"));
    // Checked in this browser before signing: only Jupiter's recurring program, no more than the total entered, and the schedule entered.
    const vtx = kind === "create"
      ? await verifyOrderTx(connection, b64, { kind: "dca", wallet: owner!, inputMint: sell.mint, outputMint: buy.mint, total: total!, orders: n, intervalSec: interval })
      : await verifyCancelTx(connection, { b64, wallet: owner!, kind: "dca" });
    const signed = await wallet.signTransaction(vtx);
    const bytes = signed.serialize();
    let bin = ""; for (const x of bytes) bin += String.fromCharCode(x);
    return api<{ signature: string }>("/api/trade/dca/execute", { method: "POST", json: { signedTransaction: btoa(bin), requestId, kind, order } });
  }

  async function create() {
    if (!owner || !valid) return;
    setBusy(true);
    let signed = false;
    try {
      const r = await api<{ transaction: string; requestId: string }>("/api/trade/dca/create", { method: "POST", json: { wallet: owner, inputMint: sell.mint, outputMint: buy.mint, inAmount: total!.toString(), numberOfOrders: n, intervalSec: interval } });
      signed = true;
      const { signature } = await signAndExecute(r.transaction, r.requestId, "create");
      toast.success(t("created"), { action: { label: tt("view"), onClick: () => window.open(explorerUrl("tx", signature, "mainnet"), "_blank", "noopener") } });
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
      const r = await api<{ transaction: string; requestId: string }>("/api/trade/dca/cancel", { method: "POST", json: { wallet: owner, order: o.orderKey } });
      built = true;
      await signAndExecute(r.transaction, r.requestId, "cancel", o.orderKey);
      toast.success(t("cancelled")); void orders.refresh(); void bal.refresh();
    } catch (e) {
      if (built && outcomeUnknown(e)) { void orders.refresh(); void bal.refresh(); toast.warning(txText(TX_UNCONFIRMED), { duration: 12_000 }); return; }
      toast.error(txText(e));
    } finally { setCancelling(null); }
  }

  if (network !== "mainnet") {
    return (
      <Card className="mx-auto max-w-lg p-6">
        <Notice tone="signal" title={tt("mainnetOnlyTitle")}>{t("mainnetOnly")}</Notice>
        {open && <Button className="mt-4 w-full" variant="secondary" onClick={() => setNetwork("mainnet")}>{tt("switchMainnet")}</Button>}
      </Card>
    );
  }

  const num = (v?: string) => (v == null || !Number.isFinite(Number(v)) ? "—" : Number(v).toLocaleString(locale, { maximumFractionDigits: 6 }));
  const every = INTERVALS.find((i) => i.s === interval)!.k;

  return (
    <div className="grid gap-6 lg:grid-cols-[420px_1fr] [&>*]:min-w-0" data-testid="dca-panel">
      {/* Closed: nothing new, but the plans already running stay listed and can be cancelled. */}
      {!open ? <MainnetClosed /> : <Card className="p-5">
        <h2 className="mb-4 font-display text-lg font-semibold">{t("new")}</h2>
        <div className="grid gap-4">
          <div className="flex items-start gap-2">
            <Field label={t("total")} htmlFor="dca-amt" className="min-w-0 flex-1" hint={bal.balance != null ? `${tt("balance")}: ${fromBaseUnits(bal.balance, sell.decimals)}` : undefined}>
              <Input id="dca-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" className="tabular" data-testid="dca-amount" />
            </Field>
            <div className="pt-[22px]"><TokenSelect value={sell} exclude={buy.mint} onChange={setSell} /></div>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2">
            <span className="text-sm text-fg-muted">{t("buyToken")}</span>
            <TokenSelect value={buy} exclude={sell.mint} onChange={setBuy} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("count")} htmlFor="dca-n"><Input id="dca-n" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, "").slice(0, 3))} className="tabular" /></Field>
            <Field label={t("every")} htmlFor="dca-int">
              <Select id="dca-int" value={String(interval)} onChange={(e) => setIntervalSec(Number(e.target.value))}>{INTERVALS.map((i) => <option key={i.s} value={i.s}>{t(i.k)}</option>)}</Select>
            </Field>
          </div>
          <div className="space-y-1.5 rounded-xl border border-border p-3 text-sm">
            <div className="flex justify-between gap-3"><span className="text-fg-muted">{t("perBuy")}</span><span className="tabular">{per ? `${num(fromBaseUnits(per, sell.decimals))} ${sell.symbol}` : "—"}{perUsd != null && sell.mint !== USDC.mint && <span className="text-fg-subtle"> ≈ ${perUsd.toFixed(2)}</span>}</span></div>
            <div className="flex justify-between gap-3"><span className="text-fg-muted">{t("schedule")}</span><span>{validCount ? t("scheduleValue", { n, every: t(every) }) : "—"}</span></div>
          </div>
          {!validCount && count !== "" && <p className="text-xs text-negative">{t("countRange")}</p>}
          {!buy.verified && <Notice tone="warning">{tt("unverifiedWarning")}</Notice>}
          {tooSmall && <Notice tone="warning">{t("tooSmall", { min: MIN_USD_PER_ORDER })}</Notice>}
          {owner && <StillNeeded items={[[!total, t("total")], [count === "", t("count")]]} />}
          {!owner ? <WalletButton fullWidth /> : <Button variant="metal" size="lg" disabled={!valid} loading={busy} onClick={create} data-testid="dca-create">{insufficient ? tt("insufficient", { symbol: sell.symbol }) : t("start")}</Button>}
          <p className="text-[11px] leading-relaxed text-fg-subtle">{t("note")}</p>
        </div>
      </Card>}

      <Card>
        <CardHeader>
          <CardTitle>{t("orders")}</CardTitle>
          <Tabs value={tab} onValueChange={(v) => { setTab(v as "active" | "history"); setPage(1); }}><TabsList><TabsTrigger value="active">{tt("open")}</TabsTrigger><TabsTrigger value="history">{tt("pastOrders")}</TabsTrigger></TabsList></Tabs>
        </CardHeader>
        {!mine ? <div className="p-5"><EmptyState title={tc("walletRequired")} /></div> : orders.error ? <div className="p-5"><ErrorState message={orders.error.message} onRetry={orders.refresh} /></div> : !orders.data ? <div className="p-5"><Skeleton className="h-40" /></div> : !orders.data.orders.length ? <div className="p-5"><EmptyState title={tab === "active" ? t("noActive") : t("noPast")} /></div> : (
          <div className="divide-y divide-border">
            {tab === "active" && !owner && <div className="px-5 py-3" data-testid="orders-connect"><WalletButton /></div>}
            {orders.data.orders.map((o) => {
              const dep = Number(o.inDeposited), used = Number(o.inUsed);
              const pct = dep > 0 && Number.isFinite(used) ? Math.min(100, (used / dep) * 100) : 0;
              return (
                <div key={o.orderKey} className="space-y-2 px-5 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium tabular"><span dir="ltr"><bdi>{orderToken(o.inputMint, orders.data?.tokens)}</bdi> → <bdi>{orderToken(o.outputMint, orders.data?.tokens)}</bdi></span> · {t("perCycle", { amount: num(o.inAmountPerCycle) })}</p>
                      <p className="text-xs text-fg-muted">{t("progress", { used: num(o.inUsed), total: num(o.inDeposited), out: num(o.outReceived) })} · {timeAgo(o.createdAt, locale)}</p>
                    </div>
                    {tab === "history" && <Badge tone={o.userClosed ? "neutral" : "positive"}>{o.userClosed ? t("statusCancelled") : t("statusDone")}</Badge>}
                    {(o.closeTx || o.openTx) && <a href={explorerUrl("tx", (o.closeTx || o.openTx)!, "mainnet")} target="_blank" rel="noopener noreferrer" className="hit text-fg-subtle hover:text-accent" aria-label={tt("view")}><ExternalLink className="size-4" /></a>}
                    {tab === "active" && owner && <Button size="sm" variant="ghost" loading={cancelling === o.orderKey} disabled={!!cancelling || orders.loading} onClick={() => cancel(o)}><X /> {tc("cancel")}</Button>}
                  </div>
                  <Progress value={pct} tone="positive" />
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
