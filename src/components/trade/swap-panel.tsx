"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { toast } from "sonner";
import { AlertTriangle, ArrowDownUp, ExternalLink, Layers, RefreshCw, Repeat, Settings2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/misc";
import { WalletButton } from "@/components/shell/wallet-button";
import { useAuth } from "@/components/providers/auth-provider";
import { useNetwork } from "@/components/providers/network-provider";
import { TokenSelect, type TradeToken } from "./token-select";
import { useTokenBalance } from "./use-balance";
import { AmountPresets } from "./amount-presets";
import { DevnetTrade, PoolTrade } from "./devnet-trade";
import { api } from "@/lib/client/api";
import { waitForConfirmation } from "@/lib/client/send-tx";
import { verifySwapTx } from "@/lib/client/verify-server-tx";
import { parseAmount } from "@/lib/solana/token-builder";
import { explorerUrl, NATIVE_MINT } from "@/lib/solana/constants";
import { fromBaseUnits, cn } from "@/lib/utils";
import { EmergencyNotice, useEmergency } from "@/components/shell/use-emergency";

type Quote = { inAmount: string; outAmount: string; otherAmountThreshold: string; priceImpactPct: string; slippageBps: number; routePlan: { swapInfo: { label: string }; percent: number }[] };

export const SOL: TradeToken = { mint: NATIVE_MINT, symbol: "SOL", name: "Solana", decimals: 9, icon: "https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/So11111111111111111111111111111111111111112/logo.png", verified: true };
export const USDC: TradeToken = { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC", name: "USD Coin", decimals: 6, icon: "https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/logo.png", verified: true };
const FEE_RESERVE = 10_000_000n; // keep 0.01 SOL for fees and rent when using "Max"

export function b64ToBytes(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const fmt = (base: string | bigint, decimals: number, locale: string, max = 6) => {
  const s = fromBaseUnits(base, decimals);
  const n = Number(s);
  return n.toLocaleString(locale, { maximumFractionDigits: n >= 1 ? Math.min(max, decimals) : Math.min(decimals, 9) });
};

export function SwapPanel() {
  const tradingPaused = useEmergency("trading").paused;
  const t = useTranslations("trade");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { network, setNetwork, mainnetEnabled } = useNetwork();
  const { user } = useAuth();
  const wallet = useWallet();
  const { connection } = useConnection();
  const params = useSearchParams();
  const linkedMint = params.get("mint") ?? undefined;
  const [mode, setMode] = useState<"swap" | "pool">(linkedMint ? "pool" : "swap");
  // A link from a token page names the token's network; follow it once.
  const linkedNet = params.get("network");
  const followed = useRef(false);
  useEffect(() => {
    if (followed.current || (linkedNet !== "devnet" && linkedNet !== "mainnet")) return;
    followed.current = true;
    if (linkedNet !== network && (linkedNet === "devnet" || mainnetEnabled)) setNetwork(linkedNet);
  }, [linkedNet, network, mainnetEnabled, setNetwork]);
  const [from, setFrom] = useState<TradeToken>(SOL);
  const [to, setTo] = useState<TradeToken>(USDC);
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(50);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [platformFee, setPlatformFee] = useState<{ lamports: string; bps: number } | null>(null);
  const [quoteAt, setQuoteAt] = useState<number | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [impactAck, setImpactAck] = useState(false);
  const [busy, setBusy] = useState<null | "building" | "checking" | "signing" | "confirming" | "recording">(null);
  const [lastSig, setLastSig] = useState<string | null>(null);
  const [confirmPref, setConfirmPref] = useState(true);
  const bal = useTokenBalance(from.mint);
  const reqId = useRef(0);

  useEffect(() => {
    if (!user) return;
    api<{ settings: { defaultSlippageBps: number; confirmTransactions: boolean } }>("/api/me/settings").then((r) => { setSlippage(r.settings.defaultSlippageBps); setConfirmPref(r.settings.confirmTransactions); }).catch(() => {});
  }, [user]);

  const base = parseAmount(amount || "0", from.decimals);
  const validAmount = base != null && base > 0n;
  const insufficient = validAmount && bal.balance != null && base! > bal.balance;

  const fetchQuote = useMemo(() => async () => {
    if (!validAmount || network !== "mainnet") { setQuote(null); setQuoteErr(null); return; }
    const id = ++reqId.current;
    setQuoting(true);
    try {
      const r = await api<{ quote: Quote; platformFee: { lamports: string; bps: number } | null }>(`/api/trade/quote?inputMint=${from.mint}&outputMint=${to.mint}&amount=${base}&slippageBps=${slippage}`);
      if (id !== reqId.current) return;
      setQuote(r.quote); setPlatformFee(r.platformFee ?? null); setQuoteAt(Date.now()); setQuoteErr(null); setImpactAck(false);
    } catch (e) {
      if (id !== reqId.current) return;
      setQuote(null); setQuoteErr((e as Error).message);
    } finally { if (id === reqId.current) setQuoting(false); }
  }, [validAmount, network, from.mint, to.mint, base, slippage]);

  useEffect(() => {
    const h = setTimeout(() => void fetchQuote(), 400);
    const r = setInterval(() => { if (document.visibilityState === "visible" && !busy && !confirming) void fetchQuote(); }, 15_000);
    return () => { clearTimeout(h); clearInterval(r); };
  }, [fetchQuote, busy, confirming]);

  const impact = quote ? Number(quote.priceImpactPct) * 100 : 0;
  const highImpact = impact > 5;
  const rate = quote ? Number(fromBaseUnits(quote.outAmount, to.decimals)) / Number(fromBaseUnits(quote.inAmount, from.decimals)) : null;

  async function execute() {
    if (!wallet.publicKey || !validAmount) return;
    setBusy("building");
    try {
      const r = await api<{ quote: Quote; transaction: string; lastValidBlockHeight: number; platformFee: { lamports: string; treasury: string } | null }>("/api/trade/swap", { method: "POST", json: { inputMint: from.mint, outputMint: to.mint, amount: base!.toString(), slippageBps: slippage, wallet: wallet.publicKey.toBase58() } });
      setBusy("checking");
      // Checked in this browser before signing: amount, slippage, OZRAN fee and a simulation of what reaches the wallet.
      const vtx = await verifySwapTx(connection, { b64: r.transaction, wallet: wallet.publicKey.toBase58(), inputMint: from.mint, outputMint: to.mint, amount: base!, slippageBps: slippage, quote: r.quote, platformFee: r.platformFee, shownFeeBps: platformFee?.bps ?? 0, shownMinOut: quote ? BigInt(quote.otherAmountThreshold) : undefined });
      setBusy("signing");
      const sig = await wallet.sendTransaction(vtx, connection, { maxRetries: 3 });
      setLastSig(sig);
      setBusy("confirming");
      const confirmed = await waitForConfirmation(connection, sig, r.lastValidBlockHeight).catch((e: Error) => { throw e; });
      if (!confirmed) throw new Error(t("notConfirmedYet"));
      if (user) { setBusy("recording"); await api("/api/trade/record", { method: "POST", json: { signature: sig } }).catch(() => {}); }
      toast.success(t("swapDone"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", sig, "mainnet"), "_blank") } });
      setAmount(""); setConfirming(false); void bal.refresh();
    } catch (e) {
      const m = (e as Error).message;
      toast.error(m.startsWith("TX_REJECTED: ") ? t("txRejected", { reason: m.slice(13) }) : /reject/i.test(m) ? t("rejected") : m === "TX_FAILED" ? t("txFailed") : m === "TX_EXPIRED" ? t("txExpired") : m);
    } finally { setBusy(null); }
  }

  if (network !== "mainnet") {
    // Jupiter has no Devnet liquidity: Devnet trading goes straight to Raydium CPMM pools.
    return (
      <div className="space-y-4">
        <DevnetTrade initialMint={linkedMint} />
        {mainnetEnabled && <Button className="mx-auto flex w-full max-w-lg" variant="ghost" onClick={() => setNetwork("mainnet")}>{t("switchMainnet")}</Button>}
      </div>
    );
  }

  // Mainnet: Jupiter routes established tokens; new tokens (e.g. just created on OZRAN) trade, or get
  // their first pool, directly on Raydium CPMM until aggregators index them.
  const modeTabs = (
    <div className="mx-auto mb-3 grid w-full max-w-lg grid-cols-2 gap-1 rounded-xl border border-border bg-surface/60 p-1" role="tablist">
      {([["swap", Repeat, t("modeSwap")], ["pool", Layers, t("modePool")]] as const).map(([k, Icon, label]) => (
        <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => setMode(k)} data-testid={`mode-${k}`} className={cn("flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-medium", mode === k ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>
          <Icon className="size-4" /> {label}
        </button>
      ))}
    </div>
  );
  if (mode === "pool") return <div>{modeTabs}<PoolTrade initialMint={linkedMint} /></div>;

  const cta = !wallet.publicKey ? null : !validAmount ? t("enterAmount") : insufficient ? t("insufficient", { symbol: from.symbol }) : !quote ? (quoting ? t("fetchingQuote") : t("noQuote")) : t("review");
  const ctaDisabled = !validAmount || insufficient || !quote || !!busy || tradingPaused;

  return (
    <div>{modeTabs}
    <Card className="mx-auto w-full max-w-lg p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold">{t("swap")}</h2>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={() => void fetchQuote()} aria-label={tc("refresh")} disabled={quoting}><RefreshCw className={cn(quoting && "animate-spin")} /></Button>
          <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)}><Settings2 /> {(slippage / 100).toString()}%</Button>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-surface-2/50 p-4">
        <div className="mb-2 flex items-center justify-between text-xs text-fg-muted">
          <span>{t("youPay")}</span>
          {bal.balance != null && (
            <span className="flex items-center gap-2">{t("balance")}: {fmt(bal.balance, from.decimals, locale)}
              <button type="button" className="rounded-md px-1.5 py-0.5 text-accent hover:bg-surface-3" onClick={() => { const m = from.mint === NATIVE_MINT ? (bal.balance! > FEE_RESERVE ? bal.balance! - FEE_RESERVE : 0n) : bal.balance!; setAmount(fromBaseUnits(m, from.decimals)); }}>{t("max")}</button>
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" aria-label={t("youPay")} className="h-auto border-0 bg-transparent p-0 text-3xl font-medium tabular shadow-none focus-visible:ring-0" />
          <TokenSelect value={from} exclude={to.mint} onChange={(tk) => { setFrom(tk); setQuote(null); }} />
        </div>
        {wallet.publicKey && <AmountPresets balance={bal.balance} decimals={from.decimals} isSol={from.mint === NATIVE_MINT} onPick={setAmount} testId="swap-presets" />}
      </div>

      <div className="relative z-10 -my-3 flex justify-center">
        <button type="button" onClick={() => { setFrom(to); setTo(from); setAmount(""); setQuote(null); }} className="grid size-9 place-items-center rounded-xl border border-border bg-surface hover:border-border-strong" aria-label={t("flip")}><ArrowDownUp className="size-4" /></button>
      </div>

      <div className="rounded-2xl border border-border bg-surface-2/50 p-4">
        <div className="mb-2 text-xs text-fg-muted">{t("youReceive")}</div>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1 truncate text-3xl font-medium tabular text-fg" aria-live="polite">{quote ? fmt(quote.outAmount, to.decimals, locale) : <span className="text-fg-subtle">0</span>}</div>
          <TokenSelect value={to} exclude={from.mint} onChange={(tk) => { setTo(tk); setQuote(null); }} />
        </div>
      </div>

      {quoteErr && <Notice tone="negative" className="mt-3">{quoteErr}</Notice>}
      {quote && (
        <dl className="mt-4 space-y-1.5 text-sm">
          <div className="flex justify-between"><dt className="text-fg-muted">{t("rate")}</dt><dd className="tabular">1 {from.symbol} ≈ {rate?.toLocaleString(locale, { maximumSignificantDigits: 6 })} {to.symbol}</dd></div>
          <div className="flex justify-between"><dt className="text-fg-muted">{t("minReceived")}</dt><dd className="tabular">{fmt(quote.otherAmountThreshold, to.decimals, locale)} {to.symbol}</dd></div>
          <div className="flex justify-between"><dt className="text-fg-muted">{t("priceImpact")}</dt><dd className={cn("tabular", impact > 5 ? "text-negative" : impact > 1 ? "text-warning" : "")}>{impact < 0.01 ? "< 0.01" : impact.toFixed(2)}%</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-fg-muted">{t("route")}</dt><dd className="truncate text-end">{quote.routePlan.map((r) => r.swapInfo.label).join(" → ")}</dd></div>
          {platformFee && <div className="flex justify-between gap-4" data-testid="swap-ozran-fee"><dt className="text-fg-muted">{t("ozranFee", { pct: platformFee.bps / 100 })}</dt><dd className="tabular">{fmt(platformFee.lamports, 9, locale)} SOL</dd></div>}
          <div className="flex justify-between"><dt className="text-fg-muted">{t("platformFee")}</dt><dd>{tc("none")}</dd></div>
          <div className="flex justify-between gap-4" data-testid="swap-network-fee"><dt className="text-fg-muted">{t("networkFee")}</dt><dd className="text-end tabular">{t("networkFeeValue")}</dd></div>
          {quoteAt && <p className="pt-1 text-xs text-fg-subtle">{t("quoteSource")}</p>}
        </dl>
      )}

      <div className="mt-5 space-y-3">
        <EmergencyNotice s="trading" />
        {!wallet.publicKey ? <WalletButton fullWidth /> : (
          <Button variant="metal" size="lg" className="w-full" disabled={ctaDisabled} loading={!!busy} onClick={() => (confirmPref || highImpact ? setConfirming(true) : execute())}>{busy ? t(`busy.${busy}`) : cta}</Button>
        )}
      </div>
      {lastSig && <a href={explorerUrl("tx", lastSig, "mainnet")} target="_blank" rel="noreferrer" className="mt-3 flex items-center justify-center gap-1 text-xs text-fg-muted hover:text-accent">{t("lastTx")} <ExternalLink className="size-3" /></a>}
      <p className="mt-4 text-center text-[11px] leading-relaxed text-fg-subtle">{t("disclaimer")}</p>

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent title={t("slippage")} description={t("slippageHint")}>
          <div className="flex flex-wrap gap-2">
            {[10, 50, 100, 300].map((b) => <Button key={b} size="sm" variant={slippage === b ? "primary" : "secondary"} onClick={() => setSlippage(b)}>{b / 100}%</Button>)}
            <Input type="number" min={0.01} max={50} step={0.1} value={slippage / 100} onChange={(e) => { const v = Math.round(Number(e.target.value) * 100); if (v >= 1 && v <= 5000) setSlippage(v); }} className="w-28" aria-label={t("customSlippage")} />
          </div>
          {slippage > 300 && <Notice tone="warning" className="mt-3">{t("highSlippage")}</Notice>}
        </DialogContent>
      </Dialog>

      <Dialog open={confirming} onOpenChange={(o) => !busy && setConfirming(o)}>
        <DialogContent title={t("confirmTitle")} description={t("confirmDesc")}>
          {quote && (
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-fg-muted">{t("youPay")}</dt><dd className="font-medium tabular">{fmt(quote.inAmount, from.decimals, locale)} {from.symbol}</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("youReceive")}</dt><dd className="font-medium tabular">≈ {fmt(quote.outAmount, to.decimals, locale)} {to.symbol}</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("minReceived")}</dt><dd className="tabular">{fmt(quote.otherAmountThreshold, to.decimals, locale)} {to.symbol}</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("slippage")}</dt><dd>{slippage / 100}%</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("priceImpact")}</dt><dd className={cn(highImpact && "text-negative")}>{impact.toFixed(2)}%</dd></div>
              {platformFee && <div className="flex justify-between gap-4" data-testid="swap-ozran-fee"><dt className="text-fg-muted">{t("ozranFee", { pct: platformFee.bps / 100 })}</dt><dd className="tabular">{fmt(platformFee.lamports, 9, locale)} SOL</dd></div>}
              {platformFee && <p className="text-[11px] text-fg-subtle">{t("feeNote")}</p>}
              <div className="flex justify-between gap-6"><dt className="text-fg-muted">{t("outputMint")}</dt><dd className="truncate font-mono text-xs">{to.mint}</dd></div>
            </dl>
          )}
          {!to.verified && <Notice tone="warning" className="mt-4" icon={<AlertTriangle className="size-4" />}>{t("unverifiedWarning")}</Notice>}
          {highImpact && (
            <label className="mt-4 flex items-start gap-2 text-sm text-negative"><input type="checkbox" checked={impactAck} onChange={(e) => setImpactAck(e.target.checked)} className="mt-0.5" />{t("impactAck", { pct: impact.toFixed(2) })}</label>
          )}
          <p className="mt-4 text-xs text-fg-subtle">{t("walletReview")}</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" disabled={!!busy} onClick={() => setConfirming(false)}>{tc("cancel")}</Button>
            <Button variant="metal" loading={!!busy} disabled={highImpact && !impactAck} onClick={execute}>{busy ? t(`busy.${busy}`) : t("confirmSwap")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
    </div>
  );
}
