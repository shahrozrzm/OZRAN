"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { toast } from "sonner";
import { AlertTriangle, ArrowDownUp, ExternalLink, RefreshCw, Settings2 } from "lucide-react";
import { useTxText } from "@/components/shell/use-tx-text";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/misc";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { useAuth } from "@/components/providers/auth-provider";
import { useRecordTrade } from "./use-record-trade";
import { SigningNotes } from "@/components/shell/signing-notes";
import { useNetwork } from "@/components/providers/network-provider";
import { TokenSelect, toTradeToken, type TradeToken } from "./token-select";
import type { MarketToken } from "@/lib/market/types";
import { useTokenBalance } from "./use-balance";
import { AmountPresets } from "./amount-presets";
import { api } from "@/lib/client/api";
import { percentToBps } from "@/lib/number-input";
import { outcomeUnknown, TX_UNCONFIRMED } from "@/lib/client/tx-errors";
import { useApi } from "@/lib/client/use-fetch";
import { FeeNote } from "./fee-note";
import { presetAmount } from "@/lib/trade/amount-presets";
import { reserveFeeBps, swapFeeLamports, type SwapFeeConfig } from "@/lib/trade/swap-fee";
import { waitForConfirmation } from "@/lib/client/send-tx";
import { verifySwapTx } from "@/lib/client/verify-server-tx";
import { parseAmount } from "@/lib/solana/token-builder";
import { explorerUrl, NATIVE_MINT } from "@/lib/solana/constants";
import { tokenPicture } from "@/lib/picture-hosts";
import { fromBaseUnits, cn } from "@/lib/utils";
import { MainnetClosed } from "@/components/shell/mainnet-closed";
import { EmergencyNotice, useEmergency } from "@/components/shell/use-emergency";
import { isServiceOpen } from "@/lib/mainnet-services";

type Quote = { inAmount: string; outAmount: string; otherAmountThreshold: string; priceImpactPct: string; slippageBps: number; routePlan: { swapInfo: { label: string }; percent: number }[] };

export const SOL: TradeToken = { mint: NATIVE_MINT, symbol: "SOL", name: "Solana", decimals: 9, icon: "https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/So11111111111111111111111111111111111111112/logo.png", verified: true };
export const USDC: TradeToken = { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC", name: "USD Coin", decimals: 6, icon: "https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/logo.png", verified: true };

const fmt = (base: string | bigint, decimals: number, locale: string, max = 6) => {
  const s = fromBaseUnits(base, decimals);
  const n = Number(s);
  return n.toLocaleString(locale, { maximumFractionDigits: n >= 1 ? Math.min(max, decimals) : Math.min(decimals, 9) });
};

/** The pay or receive token when the pair is fixed: shown, not selectable. */
function FixedToken({ token }: { token: TradeToken }) {
  return (
    <span className="flex shrink-0 items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium" dir="ltr">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {tokenPicture(token.icon) && <img src={tokenPicture(token.icon)!} alt="" referrerPolicy="no-referrer" className="size-5 rounded-full" />}{token.symbol}
    </span>
  );
}

/**
 * Swap through Jupiter on Mainnet: quote, checks in this browser, signature in the wallet, confirmation.
 * `fixed`: only SOL against this token, with Buy and Sell tabs (the OZRAN Token Hub). Everything else is the same path.
 */
export function SwapForm({ fixed, output: linked, onPair }: { fixed?: TradeToken; output?: string | null; onPair?: (from: string, to: string) => void }) {
  const tradingPaused = useEmergency("trading").paused;
  const t = useTranslations("trade");
  const txText = useTxText();
  const recordTrade = useRecordTrade();
  const tc = useTranslations("common");
  const locale = useLocale();
  const pct = (bps: number) => (bps / 10_000).toLocaleString(locale, { style: "percent", maximumFractionDigits: 2 });
  const { network, setNetwork } = useNetwork();
  const open = isServiceOpen("swaps");
  const { user } = useAuth();
  const wallet = useWallet();
  const mine = useMyWallet().address;
  const { connection } = useConnection();
  const [from, setFrom] = useState<TradeToken>(SOL);
  const [to, setTo] = useState<TradeToken>(fixed ?? USDC);
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(50);
  const [slipText, setSlipText] = useState<string | null>(null); // while it is being typed
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [platformFee, setPlatformFee] = useState<{ lamports: string; bps: number } | null>(null);
  const [quoteFor, setQuoteFor] = useState<string | null>(null);
  const [quoteAt, setQuoteAt] = useState<number | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [impactAck, setImpactAck] = useState(false);
  const [busy, setBusy] = useState<null | "building" | "checking" | "signing" | "confirming" | "recording">(null);
  const [lastSig, setLastSig] = useState<string | null>(null);
  const [confirmPref, setConfirmPref] = useState(true);
  const bal = useTokenBalance(from.mint);
  // The OZRAN fee is paid on top of the SOL spent, so the amount buttons leave room for it.
  const { data: feeCfg } = useApi<SwapFeeConfig>(network === "mainnet" ? "/api/trade/fee?network=mainnet" : null);
  const paysSol = from.mint === NATIVE_MINT;
  const extraBps = paysSol ? reserveFeeBps(feeCfg) : 0;
  // "Trade" on a token page links here with ?output=<mint> (`output`). The token is looked up, so its decimals are the real ones.
  const output = (!fixed && linked) || null;
  const [outputErr, setOutputErr] = useState<string | null>(null);
  const outputDone = useRef<string | null>(null);
  useEffect(() => {
    if (!output || network !== "mainnet" || output === NATIVE_MINT || outputDone.current === output) return;
    outputDone.current = output;
    api<{ token: MarketToken }>(`/api/market/token/${encodeURIComponent(output)}`)
      .then((r) => { const tk = toTradeToken(r.token); if (tk) { setTo(tk); setQuote(null); } else setOutputErr(t("unknownMint")); })
      .catch((e: Error) => setOutputErr(e.message));
  }, [output, network, t]);
  useEffect(() => { onPair?.(from.mint, to.mint); }, [onPair, from.mint, to.mint]);
  const reqId = useRef(0);

  useEffect(() => {
    if (!user) return;
    api<{ settings: { defaultSlippageBps: number; confirmTransactions: boolean } }>("/api/me/settings").then((r) => { setSlippage(r.settings.defaultSlippageBps); setConfirmPref(r.settings.confirmTransactions); }).catch(() => {});
  }, [user]);

  const base = parseAmount(amount || "0", from.decimals);
  const validAmount = base != null && base > 0n;
  const request = `${from.mint}:${to.mint}:${base}:${slippage}`;
  const feeOnTop = validAmount && paysSol && feeCfg?.fee ? swapFeeLamports({ inputMint: from.mint, outputMint: to.mint, inAmount: base!.toString(), outAmount: "0" }, feeCfg.fee.bps) : 0n;
  const insufficient = validAmount && bal.balance != null && base! + feeOnTop > bal.balance;

  const fetchQuote = useMemo(() => async () => {
    if (!validAmount || network !== "mainnet") { reqId.current++; setQuoting(false); setQuote(null); setQuoteErr(null); return; } // also drops an answer still on its way
    const id = ++reqId.current;
    setQuoting(true);
    try {
      const r = await api<{ quote: Quote; platformFee: { lamports: string; bps: number } | null }>(`/api/trade/quote?inputMint=${from.mint}&outputMint=${to.mint}&amount=${base}&slippageBps=${slippage}`);
      if (id !== reqId.current) return;
      setQuote(r.quote); setQuoteFor(request); setPlatformFee(r.platformFee ?? null); setQuoteAt(Date.now()); setQuoteErr(null); setImpactAck(false);
    } catch (e) {
      if (id !== reqId.current) return;
      setQuote(null); setQuoteErr((e as Error).message);
    } finally { if (id === reqId.current) setQuoting(false); }
  }, [validAmount, network, from.mint, to.mint, base, slippage, request]);

  // While the review is open or a swap is under way the figures stay as they were read. Kept in a ref: as dependencies,
  // every step of a swap asked for another quote and changed the review under the person's eyes (BUG-135).
  const reviewing = useRef(false);
  useEffect(() => { reviewing.current = !!busy || confirming; }, [busy, confirming]);
  useEffect(() => {
    const h = setTimeout(() => void fetchQuote(), 400);
    const r = setInterval(() => { if (document.visibilityState === "visible" && !reviewing.current) void fetchQuote(); }, 15_000);
    return () => { clearTimeout(h); clearInterval(r); };
  }, [fetchQuote]);

  const impact = quote ? Number(quote.priceImpactPct) * 100 : 0;
  const highImpact = impact > 5;
  const rate = quote ? Number(fromBaseUnits(quote.outAmount, to.decimals)) / Number(fromBaseUnits(quote.inAmount, from.decimals)) : null;

  // The amount, the pair or the slippage was changed after this quote: what is on screen is not what would be signed.
  const quoteOld = !!quote && quoteFor !== request;

  async function execute() {
    if (!wallet.publicKey || !validAmount || !quote || quoteOld) return;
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
      const confirmed = await waitForConfirmation(connection, sig, r.lastValidBlockHeight);
      // It may still go through: the review is closed, so that one more tap does not swap a second time (BUG-105).
      if (!confirmed) { setAmount(""); setConfirming(false); void bal.refresh(); throw new Error(TX_UNCONFIRMED); }
      // The fee receipt is written for everybody, the trade history for signed-in people; also when this page is closed now.
      const record = recordTrade(sig, "mainnet");
      if (user) { setBusy("recording"); await record; }
      toast.success(t("swapDone"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", sig, "mainnet"), "_blank", "noopener") } });
      setAmount(""); setConfirming(false); void bal.refresh();
    } catch (e) {
      toast.error(txText(e));
      // Another try needs figures of now: against the old ones "the price moved" would be the answer for ever.
      if (!outcomeUnknown(e)) void fetchQuote();
    } finally { setBusy(null); }
  }

  // Without the wish to confirm, a high price impact and an unverified token are still shown before anything is signed.
  function review() {
    if (!confirmPref && !highImpact && to.verified) return void execute();
    if (quoteAt && Date.now() - quoteAt > 20_000) void fetchQuote(); // the tab was in the background
    setConfirming(true);
  }

  if (network !== "mainnet") {
    return (
      <Card className="p-5 text-sm">
        <Notice tone="warning" title={t("mainnetOnlyTitle")}>{t("mainnetOnly")}</Notice>
        {open && <Button className="mt-4 w-full" variant="secondary" onClick={() => setNetwork("mainnet")}>{t("switchMainnet")}</Button>}
      </Card>
    );
  }
  if (!open) return <MainnetClosed className="mx-auto w-full max-w-lg" />;
  const cta = !wallet.publicKey ? null : !validAmount ? t("enterAmount") : insufficient ? t("insufficient", { symbol: from.symbol }) : !quote || quoteOld ? (quoting || quoteOld ? t("fetchingQuote") : t("noQuote")) : t("review");
  const ctaDisabled = !validAmount || insufficient || !quote || quoteOld || !!busy || tradingPaused;

  return (
    <Card className="mx-auto w-full max-w-lg p-4 sm:p-5">
      {fixed && (
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-border p-1" role="tablist">
          {([["buy", SOL, fixed], ["sell", fixed, SOL]] as const).map(([side, a, b]) => (
            <button key={side} type="button" role="tab" aria-selected={from.mint === a.mint} data-testid={`fixed-${side}`} onClick={() => { setFrom(a); setTo(b); setAmount(""); setQuote(null); }}
              className={cn("rounded-lg py-2.5 text-sm font-semibold", from.mint === a.mint ? (side === "buy" ? "bg-positive/15 text-positive" : "bg-negative/15 text-negative") : "text-fg-muted hover:text-fg")}>{t(side === "buy" ? "buyTab" : "sellTab")} <bdi>{fixed.symbol}</bdi></button>
          ))}
        </div>
      )}
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold">{t("swap")}</h2>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={() => void fetchQuote()} aria-label={tc("refresh")} disabled={quoting}><RefreshCw className={cn(quoting && "animate-spin")} /></Button>
          <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)}><Settings2 /> {pct(slippage)}</Button>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-surface-2/50 p-4">
        <div className="mb-2 flex items-center justify-between text-xs text-fg-muted">
          <span>{t("youPay")}</span>
          {bal.balance != null && (
            <span className="flex items-center gap-2">{t("balance")}: {fmt(bal.balance, from.decimals, locale)}
              <button type="button" className="rounded-md px-1.5 py-0.5 text-accent hover:bg-surface-3" onClick={() => setAmount(fromBaseUnits(presetAmount(bal.balance!, 10_000, { isSol: paysSol, extraBps }), from.decimals))} data-testid="swap-max">{t("max")}</button>
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" aria-label={t("youPay")} className="h-auto border-0 bg-transparent p-0 text-3xl font-medium tabular shadow-none focus-visible:ring-0" />
          {fixed ? <FixedToken token={from} /> : <TokenSelect value={from} exclude={to.mint} onChange={(tk) => { setFrom(tk); setQuote(null); }} />}
        </div>
        {mine && <AmountPresets balance={bal.balance} decimals={from.decimals} isSol={paysSol} extraBps={extraBps} onPick={setAmount} testId="swap-presets" />}
      </div>

      <div className="relative z-10 -my-3 flex justify-center">
        <button type="button" onClick={() => { setFrom(to); setTo(from); setAmount(""); setQuote(null); }} className="grid size-9 place-items-center rounded-xl border border-border bg-surface hover:border-border-strong" aria-label={t("flip")}><ArrowDownUp className="size-4" /></button>
      </div>

      <div className="rounded-2xl border border-border bg-surface-2/50 p-4">
        <div className="mb-2 text-xs text-fg-muted">{t("youReceive")}</div>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1 truncate text-3xl font-medium tabular text-fg" aria-live="polite">{quote ? fmt(quote.outAmount, to.decimals, locale) : <span className="text-fg-subtle">0</span>}</div>
          {fixed ? <FixedToken token={to} /> : <TokenSelect value={to} exclude={from.mint} onChange={(tk) => { setTo(tk); setQuote(null); }} />}
        </div>
      </div>

      {outputErr && <Notice tone="warning" className="mt-3">{outputErr}</Notice>}
      {quoteErr && <Notice tone="negative" className="mt-3">{quoteErr}</Notice>}
      {quote && (
        <dl className="mt-4 space-y-1.5 text-sm">
          <div className="flex justify-between"><dt className="text-fg-muted">{t("rate")}</dt><dd className="tabular">1 {from.symbol} ≈ {rate?.toLocaleString(locale, { maximumSignificantDigits: 6 })} {to.symbol}</dd></div>
          <div className="flex justify-between"><dt className="text-fg-muted">{t("minReceived")}</dt><dd className="tabular">{fmt(quote.otherAmountThreshold, to.decimals, locale)} {to.symbol}</dd></div>
          <div className="flex justify-between"><dt className="text-fg-muted">{t("priceImpact")}</dt><dd className={cn("tabular", impact > 5 ? "text-negative" : impact > 1 ? "text-warning" : "")}>{impact < 0.01 ? "< 0.01" : impact.toFixed(2)}%</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-fg-muted">{t("route")}</dt><dd className="truncate text-end">{quote.routePlan.map((r) => r.swapInfo.label).join(" → ")}</dd></div>
          <div className="flex justify-between gap-4" data-testid="swap-ozran-fee"><dt className="text-fg-muted">{platformFee ? t("ozranFee", { pct: platformFee.bps / 100 }) : t("platformFee")}</dt><dd className="tabular">{platformFee ? `${fmt(platformFee.lamports, 9, locale)} SOL` : tc("none")}</dd></div>
          <div className="flex justify-between gap-4" data-testid="swap-network-fee"><dt className="text-fg-muted">{t("networkFee")}</dt><dd className="text-end tabular">{t("networkFeeValue")}</dd></div>
          {quoteAt && <p className="pt-1 text-xs text-fg-subtle">{t("quoteSource")}</p>}
        </dl>
      )}

      <div className="mt-5 space-y-3">
        <EmergencyNotice s="trading" />
        {!wallet.publicKey ? <WalletButton fullWidth /> : (
          <Button variant="metal" size="lg" className="w-full" disabled={ctaDisabled} loading={!!busy} onClick={review}>{busy ? t(`busy.${busy}`) : cta}</Button>
        )}
      </div>
      {lastSig && <a href={explorerUrl("tx", lastSig, "mainnet")} target="_blank" rel="noreferrer" className="mt-3 flex items-center justify-center gap-1 text-xs text-fg-muted hover:text-accent">{t("lastTx")} <ExternalLink className="size-3" /></a>}
      <p className="mt-4 text-center text-[11px] leading-relaxed text-fg-subtle">{t("disclaimer")}</p>

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent title={t("slippage")} description={t("slippageHint")}>
          <div className="flex flex-wrap gap-2">
            {[10, 50, 100, 300].map((b) => <Button key={b} size="sm" aria-pressed={slippage === b} variant={slippage === b ? "primary" : "secondary"} onClick={() => { setSlippage(b); setSlipText(null); }}>{b / 100}%</Button>)}
            <Input inputMode="decimal" dir="ltr" value={slipText ?? String(slippage / 100)} aria-invalid={slipText !== null && percentToBps(slipText, 1, 5000) === null} onChange={(e) => { setSlipText(e.target.value); const v = percentToBps(e.target.value, 1, 5000); if (v !== null) setSlippage(v); }} onBlur={() => setSlipText(null)} className="w-28" aria-label={t("customSlippage")} data-testid="swap-slippage" />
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
              <div className="flex justify-between"><dt className="text-fg-muted">{t("slippage")}</dt><dd>{pct(slippage)}</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("priceImpact")}</dt><dd className={cn(highImpact && "text-negative")}>{impact.toFixed(2)}%</dd></div>
              {platformFee && <div className="flex justify-between gap-4" data-testid="swap-ozran-fee"><dt className="text-fg-muted">{t("ozranFee", { pct: platformFee.bps / 100 })}</dt><dd className="tabular">{fmt(platformFee.lamports, 9, locale)} SOL</dd></div>}
              {platformFee && <FeeNote />}
              <div className="flex justify-between gap-6"><dt className="text-fg-muted">{t("outputMint")}</dt><dd className="truncate font-mono text-xs">{to.mint}</dd></div>
            </dl>
          )}
          {!quote && quoteErr && <Notice tone="negative">{quoteErr}</Notice>}
          {!to.verified && <Notice tone="warning" className="mt-4" icon={<AlertTriangle className="size-4" />}>{t("unverifiedWarning")}</Notice>}
          {highImpact && (
            <label className="mt-4 flex items-start gap-2 text-sm text-negative"><input type="checkbox" checked={impactAck} onChange={(e) => setImpactAck(e.target.checked)} className="mt-0.5" />{t("impactAck", { pct: impact.toFixed(2) })}</label>
          )}
          <p className="mt-4 text-xs text-fg-subtle">{t("walletReview")}</p>
          <SigningNotes network="mainnet" history className="mt-3" />
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" disabled={!!busy} onClick={() => setConfirming(false)}>{tc("cancel")}</Button>
            <Button variant="metal" loading={!!busy} disabled={!quote || quoteOld || (highImpact && !impactAck)} onClick={execute}>{busy ? t(`busy.${busy}`) : t("confirmSwap")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
