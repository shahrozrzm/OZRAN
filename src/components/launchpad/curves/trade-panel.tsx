"use client";
import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { toast } from "sonner";
import { ArrowDownUp, ShieldAlert } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Notice } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { AmountPresets } from "@/components/trade/amount-presets";
import { useTokenBalance } from "@/components/trade/use-balance";
import { SELL_PRESETS_BPS, sellPreset } from "@/lib/trade/amount-presets";
import { EmergencyNotice, useEmergency } from "@/components/shell/use-emergency";
import { api } from "@/lib/client/api";
import { outcomeUnknown } from "@/lib/client/tx-errors";
import { SigningNotes } from "@/components/shell/signing-notes";
import { sendWithWallet, confirmOrThrow } from "@/lib/client/send-tx";
import { notRateLimited, readWithRetry } from "@/lib/client/read-retry";
import { NATIVE_MINT, explorerUrl } from "@/lib/solana/constants";
import { cn, formatNumber, fromBaseUnits, toBaseUnits } from "@/lib/utils";
import {
  buildBuy, buildSell, buyOverhead, curveReserves, decodePosition, positionPda, quoteBuy, quoteSell, spotPrice, withSlippage, CurveMathError,
  type CurveState, type PositionState,
} from "@/lib/launchpad/curve";
import { fmtPrice, useCurveErrorText } from "./shared";


type Quote =
  | { kind: "buy"; tokensOut: bigint; minOut: bigint; cost: bigint; platformFee: bigint; creatorFee: bigint; capped: boolean; impactPct: number; maxSol: bigint }
  | { kind: "sell"; solOut: bigint; minOut: bigint; platformFee: bigint; creatorFee: bigint; impactPct: number; tokensIn: bigint };

export function TradePanel({ curve, decimals, network, now, onTraded }: { curve: CurveState; decimals: number | null; network: "devnet" | "mainnet"; now: number; onTraded: () => void }) {
  const t = useTranslations("curves.trade");
  const te = useTranslations("curves.errors");
  const errorText = useCurveErrorText();
  const locale = useLocale();
  const { connection } = useConnection();
  const wallet = useWallet();
  const { key: mine } = useMyWallet();
  const mint = curve.mint.toBase58();
  const sol = useTokenBalance(NATIVE_MINT);
  const tok = useTokenBalance(mint);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [slip, setSlip] = useState(100);
  const [busy, setBusy] = useState(false);
  // Read for one wallet: after a change of wallet the last one's position must not decide limits and deposits.
  const [held, setHeld] = useState<{ owner: string; position: PositionState | null } | null>(null);
  const known = held && held.owner === mine?.toBase58() ? held : null;
  const position = known?.position ?? null;
  // Known only once the position was read: a wallet without one also pays the account deposits.
  const firstBuy = known ? !known.position : null;
  const { paused } = useEmergency("launchpadContribute");

  useEffect(() => {
    if (!mine) return;
    let live = true;
    void readWithRetry(() => connection.getAccountInfo(positionPda(curve.address, mine), "confirmed"), { stopped: () => !live, retryable: notRateLimited }).then((r) => {
      if (live && r.ok) setHeld({ owner: mine.toBase58(), position: r.value ? decodePosition(r.value.data) : null });
    });
    return () => { live = false; };
  }, [connection, mine, curve.address, curve.buys, curve.sells]);

  const fees = curve.platformFeeBps + curve.creatorFeeBps;
  const quote = useMemo((): Quote | { error: string } | null => {
    if (decimals == null || !amount || Number(amount) <= 0) return null;
    const before = spotPrice(curve.vs, curve.vt, decimals);
    try {
      if (side === "buy") {
        const maxSol = toBaseUnits(amount, 9);
        const q = quoteBuy(curveReserves(curve), maxSol, curve.platformFeeBps, curve.creatorFeeBps, curve.graduationSol - curve.realSol);
        const after = spotPrice(q.after.vs, q.after.vt, decimals);
        return { kind: "buy", tokensOut: q.tokensOut, minOut: withSlippage(q.tokensOut, slip), cost: q.totalCost, platformFee: q.platformFee, creatorFee: q.creatorFee, capped: q.capped, impactPct: before ? ((after - before) / before) * 100 : 0, maxSol };
      }
      const tokensIn = toBaseUnits(amount, decimals);
      const q = quoteSell(curveReserves(curve), tokensIn, curve.platformFeeBps, curve.creatorFeeBps);
      const after = spotPrice(q.after.vs, q.after.vt, decimals);
      return { kind: "sell", solOut: q.solOutNet, minOut: withSlippage(q.solOutNet, slip), platformFee: q.platformFee, creatorFee: q.creatorFee, impactPct: before ? ((after - before) / before) * 100 : 0, tokensIn };
    } catch (e) {
      return { error: e instanceof CurveMathError ? e.kind : "math" };
    }
  }, [amount, side, slip, curve, decimals]);

  // Limits the program enforces, checked here first so the user is told before signing.
  const protecting = now < curve.protectionEndTs;
  const limitKey = useMemo(() => {
    if (!quote || "error" in quote) return null;
    if (quote.kind === "buy") {
      const solIn = quote.cost - quote.platformFee - quote.creatorFee;
      if (curve.maxBuySol > 0n && solIn > curve.maxBuySol) return "maxBuy";
      if (protecting && curve.protectionMaxBuySol > 0n && (position?.protectionSol ?? 0n) + solIn > curve.protectionMaxBuySol) return "protectionLimit";
      if (curve.maxWalletTokens > 0n && (tok.balance ?? 0n) + quote.tokensOut > curve.maxWalletTokens) return "maxWallet";
      if (sol.balance != null && quote.cost + buyOverhead(firstBuy) > sol.balance) return "noSol";
    } else {
      if (protecting && curve.protectionNoSell) return "sellLocked";
      if (curve.maxSellTokens > 0n && quote.tokensIn > curve.maxSellTokens) return "maxSell";
      if (tok.balance != null && quote.tokensIn > tok.balance) return "noTokens";
    }
    return null;
  }, [quote, curve, protecting, position, tok.balance, sol.balance, firstBuy]);

  const notStarted = now < curve.startTs;
  const trading = curve.status === "trading" && !notStarted;

  async function submit() {
    if (!wallet.publicKey || !quote || "error" in quote) return;
    setBusy(true);
    try {
      const ixs = quote.kind === "buy"
        ? buildBuy({ trader: wallet.publicKey, curve, maxSol: quote.maxSol, minTokensOut: quote.minOut })
        : buildSell({ trader: wallet.publicKey, curve, tokensIn: quote.tokensIn, minSolOut: quote.minOut });
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, ixs);
      toast.message(t("sent"));
      await confirmOrThrow(connection, signature, lastValidBlockHeight);
      await api(`/api/launchpad/curves/${curve.address.toBase58()}/sync`, { method: "POST", json: { network, signature } }).catch(() => {});
      toast.success(t("done"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", signature, network), "_blank", "noopener") } });
      setAmount("");
      void sol.refresh(); void tok.refresh();
      onTraded();
    } catch (e) {
      if (outcomeUnknown(e)) { setAmount(""); void sol.refresh(); void tok.refresh(); onTraded(); }
      toast.error(errorText(e));
    } finally { setBusy(false); }
  }

  const symbol = "SOL";
  return (
    <Card data-testid="curve-trade">
      <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><ArrowDownUp className="size-4" /> {t("title")}</CardTitle></CardHeader>
      <CardContent className="grid gap-3">
        <EmergencyNotice s="launchpadContribute" />
        {curve.status !== "trading" ? <Notice tone="signal">{t("closed")}</Notice>
          : notStarted ? <Notice tone="signal">{t("startsAt", { time: new Date(curve.startTs * 1000).toLocaleString(locale) })}</Notice> : null}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1">
          {(["buy", "sell"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={side === s} onClick={() => { setSide(s); setAmount(""); }} data-testid={`curve-side-${s}`}
              className={cn("rounded-lg py-1.5 text-sm font-medium", side === s ? (s === "buy" ? "bg-positive/15 text-positive" : "bg-negative/15 text-negative") : "text-fg-muted")}>
              {t(s)}
            </button>
          ))}
        </div>
        <label className="text-xs text-fg-muted" htmlFor="curve-amount">{side === "buy" ? t("payLabel") : t("sellLabel")}</label>
        <Input id="curve-amount" inputMode="decimal" value={amount} placeholder="0.0" dir="ltr" data-testid="curve-amount"
          onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, "").slice(0, 24))} />
        <p className="text-xs text-fg-subtle" dir="ltr">
          {t("balance")}: {side === "buy" ? (sol.balance != null ? `${fromBaseUnits(sol.balance, 9)} ${symbol}` : "—") : (tok.balance != null && decimals != null ? fromBaseUnits(tok.balance, decimals) : "—")}
        </p>
        {side === "buy" ? (
          <AmountPresets balance={sol.balance} decimals={9} isSol extraBps={fees} onPick={setAmount} testId="curve-buy-presets" disabled={!trading} />
        ) : (
          <div className="grid grid-cols-4 gap-1.5" data-testid="curve-sell-presets">
            {SELL_PRESETS_BPS.map((b) => (
              <button key={b} type="button" disabled={!trading || !tok.balance || decimals == null} data-testid={`curve-sell-${b / 100}`}
                onClick={() => tok.balance && decimals != null && setAmount(fromBaseUnits(sellPreset(tok.balance, b), decimals))}
                className="rounded-lg border border-border py-1.5 text-xs font-medium tabular text-fg-muted hover:border-border-strong hover:text-fg disabled:opacity-40">
                {b === 10_000 ? t("all") : `${b / 100}%`}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 text-xs text-fg-muted">
          <label htmlFor="curve-slip">{t("slippage")}</label>
          <Select id="curve-slip" value={String(slip)} onChange={(e) => setSlip(Number(e.target.value))} className="h-8 w-24">
            {[50, 100, 200, 500].map((b) => <option key={b} value={b}>{b / 100}%</option>)}
          </Select>
        </div>

        {quote && "error" in quote && <Notice tone="warning">{te(`math.${quote.error}`)}</Notice>}
        {quote && !("error" in quote) && decimals != null && (
          <dl className="grid gap-1 rounded-xl border border-border p-3 text-xs" data-testid="curve-quote">
            <Row k={t("receive")} v={quote.kind === "buy" ? fromBaseUnits(quote.tokensOut, decimals) : `${fromBaseUnits(quote.solOut, 9)} SOL`} />
            <Row k={t("minReceive")} v={quote.kind === "buy" ? fromBaseUnits(quote.minOut, decimals) : `${fromBaseUnits(quote.minOut, 9)} SOL`} />
            {quote.kind === "buy" && <Row k={t("totalCost")} v={`${fromBaseUnits(quote.cost, 9)} SOL`} />}
            <Row k={t("platformFee", { bps: curve.platformFeeBps })} v={`${fromBaseUnits(quote.platformFee, 9)} SOL`} />
            <Row k={t("creatorFee", { bps: curve.creatorFeeBps })} v={`${fromBaseUnits(quote.creatorFee, 9)} SOL`} />
            <Row k={t("impact")} v={`${formatNumber(quote.impactPct, locale, { maxFrac: 2 })}%`} warn={Math.abs(quote.impactPct) >= 5} />
            <Row k={t("priceNow")} v={`${fmtPrice(spotPrice(curve.vs, curve.vt, decimals))} SOL`} />
            {quote.kind === "buy" && quote.capped && <p className="pt-1 text-signal">{t("capped")}</p>}
          </dl>
        )}
        {limitKey && <Notice tone="warning" icon={<ShieldAlert className="size-4" />}><span data-testid="curve-limit">{t(`limits.${limitKey}`)}</span></Notice>}
        <SigningNotes network={network} />
        {wallet.publicKey && trading && !paused && <StillNeeded items={[[!amount, side === "buy" ? t("payLabel") : t("sellLabel")]]} />}
        {!wallet.publicKey ? <WalletButton /> : (
          <Button onClick={submit} loading={busy} disabled={!trading || paused || !quote || "error" in quote || !!limitKey} data-testid="curve-submit"
            variant={side === "buy" ? "metal" : "secondary"}>
            {side === "buy" ? t("buyCta") : t("sellCta")}
          </Button>
        )}
        <p className="text-[11px] text-fg-subtle">{t("signNote")}</p>
      </CardContent>
    </Card>
  );
}

function Row({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return <div className="flex justify-between gap-3"><dt className="text-fg-muted">{k}</dt><dd className={cn("tabular", warn && "text-warning")} dir="ltr">{v}</dd></div>;
}
