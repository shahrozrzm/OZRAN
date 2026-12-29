"use client";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { toast } from "sonner";
import { ArrowDownRight, ArrowUpRight, BarChart3, Copy, ExternalLink, Pause, Play, Plus, Radio, Settings2, Trash2, Users } from "lucide-react";
import { useTxText } from "@/components/shell/use-tx-text";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { useNetwork } from "@/components/providers/network-provider";
import { MainnetClosed } from "@/components/shell/mainnet-closed";
import { isServiceOpen } from "@/lib/mainnet-services";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { attempt } from "@/lib/client/attempt";
import { executeCopy, previewCopy, type CopyPlan, type CopyPreview } from "@/lib/client/copy-exec";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { parseAmount } from "@/lib/solana/token-builder";
import { explorerUrl } from "@/lib/solana/constants";
import { useTokenBalance } from "./use-balance";
import { useRecordTrade } from "./use-record-trade";
import { LOSS_NEEDS_YES_PCT } from "@/lib/trade/reference-price";
import { CopyBot } from "./copy-bot";
import { CopyAutomation } from "./copy-automation";
import { VaultAutomation } from "./vault-automation";
import { LeaderStats } from "./leader-stats";
import { cn, fromBaseUnits, shortAddress, timeAgo } from "@/lib/utils";

type Follow = { id: string; address: string; label: string; network: "devnet" | "mainnet"; sizing: "fixed" | "ratio"; fixedLamports: string; ratioBps: number; maxLamports: string; slippageBps: number; copySells: boolean; enabled: boolean };
type Signal = { signature: string; blockTime: number | null; side: "buy" | "sell"; mint: string; decimals: number; solLamports: string; tokenAmount: string; soldShareBps: number | null; followId: string; leader: string; label: string; slippageBps: number; suggestedLamports: string | null };

const sol = (lamports: string | bigint, locale: string) => Number(fromBaseUnits(lamports, 9)).toLocaleString(locale, { maximumFractionDigits: 4 });
const tok = (v: string | bigint, d: number, locale: string) => Number(fromBaseUnits(v, d)).toLocaleString(locale, { maximumFractionDigits: 4 });

export function CopyTrade() {
  const t = useTranslations("copyTrade");
  const { network } = useNetwork();
  const myWallet = useMyWallet().address;
  const follows = useApi<{ follows: Follow[] }>("/api/copy-trade/follows");
  const [botOn, setBotOn] = useState(false);
  const signals = useApi<{ signals: Signal[]; following: number; partial: boolean }>(`/api/copy-trade/signals?network=${network}`, { refreshMs: botOn ? 15_000 : 25_000, background: botOn });
  const [editing, setEditing] = useState<Follow | "new" | null>(null);
  const [copying, setCopying] = useState<Signal | null>(null);
  const [statsFor, setStatsFor] = useState<Follow | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const newest = useRef(0);
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  // Highlight signals that arrive while the page is open, and announce them once.
  useEffect(() => {
    const list = signals.data?.signals;
    if (!list) return;
    if (!seen.current) { seen.current = new Set(list.map((s) => s.signature)); newest.current = Math.max(0, ...list.map((s) => s.blockTime ?? 0)); return; }
    const unseen = list.filter((s) => !seen.current!.has(s.signature));
    unseen.forEach((s) => seen.current!.add(s.signature));
    // Older trades that were only read later are not news.
    const added = unseen.filter((s) => s.blockTime == null || s.blockTime >= newest.current);
    newest.current = Math.max(newest.current, ...list.map((s) => s.blockTime ?? 0));
    if (added.length) {
      setFresh(new Set(added.map((s) => s.signature)));
      if (!botOn) toast.info(t("newSignals", { count: added.length }));
    }
  }, [signals.data, t, botOn]);

  const mine = follows.data?.follows.filter((f) => f.network === network) ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] [&>*]:min-w-0">
      <section>
        <Notice tone="signal" className="mb-4" title={t("howTitle")}>{t("how")}</Notice>
        <CopyBot signals={signals.data?.signals} network={network} running={botOn} onRunningChange={setBotOn} />
        {/* One wallet, one panel: a deposit must never go to the bot of the wallet that was connected before. */}
        <CopyAutomation key={`auto:${network}:${myWallet}`} network={network} />
        <VaultAutomation key={`vault:${network}:${myWallet}`} network={network} />
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Radio className="size-4 text-accent" /> {t("feed")}</h2>
          {signals.loading && <span className="text-xs text-fg-subtle">{t("refreshing")}</span>}
        </div>
        {signals.data?.partial && <p className="mb-3 text-xs text-fg-muted" data-testid="signals-partial">{t("partial")}</p>}
        {signals.error ? <ErrorState message={signals.error.message} onRetry={signals.refresh} /> : !signals.data ? <Skeleton className="h-64" /> : !signals.data.signals.length ? (
          <EmptyState icon={<Radio className="size-5" />} title={mine.length ? t("noSignals") : t("followFirst")} description={mine.length ? t("noSignalsDesc") : t("followFirstDesc")} action={!mine.length ? <Button variant="secondary" onClick={() => setEditing("new")}><Plus /> {t("follow")}</Button> : undefined} />
        ) : (
          <ul className="space-y-2" data-testid="copy-signals">
            <AnimatePresence initial={false}>
              {signals.data.signals.map((s) => <SignalRow key={s.signature} s={s} fresh={fresh.has(s.signature)} onCopy={() => setCopying(s)} />)}
            </AnimatePresence>
          </ul>
        )}
      </section>

      <aside>
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-medium"><Users className="size-4" /> {t("following")}</h2>
            <Button size="sm" variant="metal" onClick={() => setEditing("new")} data-testid="copy-follow"><Plus /> {t("follow")}</Button>
          </div>
          {follows.error ? <ErrorState message={follows.error.message} onRetry={follows.refresh} /> : follows.loading && !follows.data ? <Skeleton className="h-24" /> : !mine.length ? <p className="py-6 text-center text-sm text-fg-muted">{t("nobody", { network })}</p> : (
            <ul className="space-y-2">
              {mine.map((f) => (
                <li key={f.id} className={cn("rounded-xl border border-border p-3 transition-opacity", !f.enabled && "opacity-60")}>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1"><p className="truncate font-medium">{f.label}</p><p className="font-mono text-[11px] text-fg-subtle" dir="ltr">{shortAddress(f.address, 6, 6)}</p></div>
                    <Button size="icon" variant="ghost" aria-label={f.enabled ? t("pause") : t("resume")} onClick={() => attempt(async () => { await api(`/api/copy-trade/follows/${f.id}`, { method: "PATCH", json: { enabled: !f.enabled } }); void follows.refresh(); void signals.refresh(); })}>{f.enabled ? <Pause /> : <Play />}</Button>
                    <Button size="icon" variant="ghost" aria-label={t("stats.open")} onClick={() => setStatsFor(f)} data-testid="copy-stats-open"><BarChart3 /></Button>
                    <Button size="icon" variant="ghost" aria-label={t("edit")} onClick={() => setEditing(f)}><Settings2 /></Button>
                  </div>
                  <p className="mt-2 text-xs text-fg-muted">{f.sizing === "fixed" ? t("sizingFixedShort", { sol: fromBaseUnits(f.fixedLamports, 9) }) : t("sizingRatioShort", { pct: f.ratioBps / 100, max: fromBaseUnits(f.maxLamports, 9) })} · {f.copySells ? t("buysAndSells") : t("buysOnly")}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </aside>

      <FollowDialog value={editing} onClose={() => setEditing(null)} onSaved={() => { follows.refresh(); signals.refresh(); }} network={network} />
      <CopyDialog signal={copying} network={network} onClose={() => setCopying(null)} />
      <Dialog open={!!statsFor} onOpenChange={(o) => !o && setStatsFor(null)}>
        <DialogContent title={t("stats.title", { label: statsFor?.label ?? "" })} description={statsFor ? shortAddress(statsFor.address, 6, 6) : undefined}>
          {statsFor && <LeaderStats address={statsFor.address} network={statsFor.network} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SignalRow({ s, fresh, onCopy }: { s: Signal; fresh: boolean; onCopy: () => void }) {
  const t = useTranslations("copyTrade");
  const locale = useLocale();
  const { network } = useNetwork();
  const buy = s.side === "buy";
  return (
    <motion.li layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className={cn("card flex items-center gap-3 p-3", fresh && "ring-1 ring-accent/60")}>
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", buy ? "bg-positive/15 text-positive" : "bg-negative/15 text-negative")}>{buy ? <ArrowDownRight className="size-4" /> : <ArrowUpRight className="size-4" />}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm"><span className="font-medium">{s.label}</span> {buy ? t("bought") : t("sold")} <span className="font-mono text-xs" dir="ltr">{shortAddress(s.mint, 4, 4)}</span></p>
        <p className="text-xs text-fg-muted tabular">
          {buy ? t("paid", { sol: sol(s.solLamports, locale) }) : t("received", { sol: sol(s.solLamports, locale) })}
          {s.soldShareBps != null && ` · ${t("share", { pct: (s.soldShareBps / 100).toFixed(0) })}`}
          {s.blockTime && ` · ${timeAgo(new Date(s.blockTime * 1000).toISOString(), locale)}`}
        </p>
      </div>
      <a href={explorerUrl("tx", s.signature, network)} target="_blank" rel="noreferrer" className="hidden text-fg-subtle hover:text-fg sm:block" aria-label={t("viewLeaderTx")}><ExternalLink className="size-4" /></a>
      <Button size="sm" variant={buy ? "metal" : "secondary"} onClick={onCopy} data-testid="copy-signal"><Copy /> {t("copy")}</Button>
    </motion.li>
  );
}

function FollowDialog({ value, onClose, onSaved, network }: { value: Follow | "new" | null; onClose: () => void; onSaved: () => void; network: "devnet" | "mainnet" }) {
  const t = useTranslations("copyTrade");
  const tc = useTranslations("common");
  const isNew = value === "new";
  const f = value && value !== "new" ? value : null;
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [sizing, setSizing] = useState<"fixed" | "ratio">("fixed");
  const [fixedSol, setFixedSol] = useState("0.1");
  const [ratio, setRatio] = useState("10");
  const [maxSol, setMaxSol] = useState("1");
  const [slippage, setSlippage] = useState("1");
  const [copySells, setCopySells] = useState(true);
  const [busy, setBusy] = useState(false);
  const [checkStats, setCheckStats] = useState(false);

  useEffect(() => {
    if (!value) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the edited follow into the form when the dialog opens
    setCheckStats(false); setAddress(f?.address ?? ""); setLabel(f?.label ?? ""); setSizing(f?.sizing ?? "fixed");
    setFixedSol(f ? fromBaseUnits(f.fixedLamports, 9) : "0.1"); setRatio(f ? String(f.ratioBps / 100) : "10");
    setMaxSol(f ? fromBaseUnits(f.maxLamports, 9) : "1"); setSlippage(f ? String(f.slippageBps / 100) : "1"); setCopySells(f?.copySells ?? true);
  }, [value, f]);

  const fixedL = parseAmount(fixedSol, 9);
  const maxL = parseAmount(maxSol, 9);
  const ratioBps = Math.round(Number(ratio) * 100);
  const slipBps = Math.round(Number(slippage) * 100);
  const valid = (!isNew || isValidSolanaAddress(address.trim())) && label.trim() && fixedL && fixedL >= 1_000_000n && maxL && maxL >= 1_000_000n && ratioBps >= 10 && ratioBps <= 10_000 && slipBps >= 1 && slipBps <= 5_000;

  async function save() {
    setBusy(true);
    try {
      const settings = { label: label.trim(), sizing, fixedLamports: fixedL!.toString(), ratioBps, maxLamports: maxL!.toString(), slippageBps: slipBps, copySells, enabled: f?.enabled ?? true };
      if (isNew) await api("/api/copy-trade/follows", { method: "POST", json: { ...settings, address: address.trim(), network } });
      else await api(`/api/copy-trade/follows/${f!.id}`, { method: "PATCH", json: settings });
      toast.success(t("saved"));
      onSaved(); onClose();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  async function remove() {
    if (!f) return;
    setBusy(true);
    try { await api(`/api/copy-trade/follows/${f.id}`, { method: "DELETE" }); onSaved(); onClose(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={isNew ? t("followTitle") : t("editTitle")} description={t("followDesc", { network })}>
        {isNew && !isServiceOpen("copy-following", network) ? <MainnetClosed /> : <div className="grid gap-4">
          {isNew && <Field label={t("leaderAddress")} htmlFor="ct-addr" error={address.trim() && !isValidSolanaAddress(address.trim()) ? tc("invalidAddress") : undefined}><Input id="ct-addr" value={address} onChange={(e) => { setAddress(e.target.value); setCheckStats(false); }} className="font-mono text-xs" dir="ltr" /></Field>}
          {isNew && isValidSolanaAddress(address.trim()) && (checkStats
            ? <LeaderStats address={address.trim()} network={network} />
            : <Button variant="secondary" size="sm" onClick={() => setCheckStats(true)} data-testid="copy-stats-check"><BarChart3 /> {t("stats.check")}</Button>)}
          <Field label={t("label")} htmlFor="ct-label"><Input id="ct-label" value={label} maxLength={48} onChange={(e) => setLabel(e.target.value)} /></Field>
          <Field label={t("sizing")} htmlFor="ct-sizing">
            <Select id="ct-sizing" value={sizing} onChange={(e) => setSizing(e.target.value as "fixed" | "ratio")}><option value="fixed">{t("sizingFixed")}</option><option value="ratio">{t("sizingRatio")}</option></Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {sizing === "fixed" ? <Field label={t("fixedSol")} htmlFor="ct-fixed"><Input id="ct-fixed" inputMode="decimal" value={fixedSol} onChange={(e) => setFixedSol(e.target.value.replace(/[^\d.]/g, ""))} /></Field>
              : <Field label={t("ratioPct")} htmlFor="ct-ratio"><Input id="ct-ratio" inputMode="decimal" value={ratio} onChange={(e) => setRatio(e.target.value.replace(/[^\d.]/g, ""))} /></Field>}
            <Field label={t("maxSol")} htmlFor="ct-max"><Input id="ct-max" inputMode="decimal" value={maxSol} onChange={(e) => setMaxSol(e.target.value.replace(/[^\d.]/g, ""))} /></Field>
            <Field label={t("slippagePct")} htmlFor="ct-slip"><Input id="ct-slip" inputMode="decimal" value={slippage} onChange={(e) => setSlippage(e.target.value.replace(/[^\d.]/g, ""))} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={copySells} onChange={(e) => setCopySells(e.target.checked)} className="size-4 accent-[var(--color-accent)]" /> {t("copySells")}</label>
          <Notice tone="warning">{t("risk")}</Notice>
          <StillNeeded items={[[isNew && !isValidSolanaAddress(address.trim()), t("leaderAddress")], [!label.trim(), t("label")], [!fixedL || fixedL < 1_000_000n, t("fixedSol")], [!(ratioBps >= 10 && ratioBps <= 10_000), t("ratioPct")], [!maxL || maxL < 1_000_000n, t("maxSol")], [!(slipBps >= 1 && slipBps <= 5_000), t("slippagePct")]]} />
          <div className="flex gap-2">
            {f && <Button variant="ghost" className="text-negative" onClick={remove} disabled={busy}><Trash2 /> {t("unfollow")}</Button>}
            <Button variant="metal" className="flex-1" loading={busy} disabled={!valid} onClick={save}>{t("save")}</Button>
          </div>
        </div>}
      </DialogContent>
    </Dialog>
  );
}

function CopyDialog({ signal, network, onClose }: { signal: Signal | null; network: "devnet" | "mainnet"; onClose: () => void }) {
  const t = useTranslations("copyTrade");
  const tt = useTranslations("trade");
  const txText = useTxText();
  const locale = useLocale();
  const wallet = useWallet();
  const { connection } = useConnection();
  const tokenBal = useTokenBalance(signal?.side === "sell" ? signal.mint : null);
  // What is being bought: anybody can name a token as they like, and a leader can buy anything (BUG-139).
  const facts = useApi<{ token: { symbol: string; verified: boolean } }>(signal?.side === "buy" && network === "mainnet" ? `/api/market/token/${signal.mint}` : null);
  const unverified = signal?.side === "buy" && network === "mainnet" && !facts.loading && !facts.data?.token.verified;
  const [amount, setAmount] = useState("");
  const [preview, setPreview] = useState<CopyPreview | null>(null);
  const [impactFor, setImpactFor] = useState<CopyPreview | null>(null); // the preview whose price impact was accepted
  const recordTrade = useRecordTrade();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<"quote" | "sign" | null>(null);

  // Defaults: the suggested SOL size for buys, the leader's sold share of the user's own balance for sells.
  const filled = useRef<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- closed: the next signal starts without this one's figures
    if (!signal) { filled.current = null; setAmount(""); setPreview(null); return; }
    // Once per signal: a balance read later must not replace what the person has typed since (BUG-139).
    if (filled.current === signal.signature || (signal.side === "sell" && tokenBal.balance == null)) return;
    filled.current = signal.signature;
    setPreview(null); setErr(null);
    if (signal.side === "buy") setAmount(signal.suggestedLamports ? fromBaseUnits(signal.suggestedLamports, 9) : "");
    else if (tokenBal.balance != null) setAmount(fromBaseUnits((tokenBal.balance * BigInt(signal.soldShareBps ?? 10_000)) / 10_000n, signal.decimals));
  }, [signal, tokenBal.balance]);

  const decimals = signal?.side === "buy" ? 9 : signal?.decimals ?? 0;
  const amountIn = amount ? parseAmount(amount, decimals) : null;
  const plan: CopyPlan | null = signal && amountIn && amountIn > 0n ? { network, side: signal.side, mint: signal.mint, amountIn, slippageBps: signal.slippageBps } : null;

  const [round, setRound] = useState(0); // one more after a try that did not go through
  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the quote belongs to the amount entered
    if (!plan) { setPreview(null); setBusy((b) => (b === "quote" ? null : b)); return; }
    const id = setTimeout(() => {
      setBusy("quote"); setErr(null);
      previewCopy(connection, plan).then((p) => live && setPreview(p)).catch((e: Error) => { if (live) { setPreview(null); setErr(txText(e)); } }).finally(() => live && setBusy(null));
    }, 400);
    return () => { live = false; clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-quote when the plan's values change, not its object identity
  }, [connection, network, signal?.signature, amount, round]);

  // A thin market can take a large part of the money: shown, and above the limit accepted first, as in a swap (BUG-124).
  const impact = preview?.priceImpactPct ?? 0;
  const highImpact = impact > LOSS_NEEDS_YES_PCT;
  const impactOk = !highImpact || impactFor === preview;

  async function run() {
    if (!plan || !preview || !impactOk) return;
    setBusy("sign");
    try {
      const r = await executeCopy(connection, wallet, plan, preview);
      if (r.confirmed && network === "mainnet") void recordTrade(r.signature, network);
      (r.confirmed ? toast.success : toast.warning)(r.confirmed ? t("copied") : t("pending"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", r.signature, network), "_blank", "noopener") } });
      onClose();
    } catch (e) {
      const m = (e as Error).message;
      toast.error(m === "INSUFFICIENT_FUNDS" ? t("insufficient") : txText(m));
      // The next try needs a quote of now: against the old one "the price moved" would be the answer for ever.
      setPreview(null); setRound((r) => r + 1);
    } finally { setBusy(null); }
  }

  if (!signal) return null;
  const outDecimals = signal.side === "buy" ? signal.decimals : 9;
  return (
    <Dialog open onOpenChange={(o) => !o && busy !== "sign" && onClose()}>
      <DialogContent title={signal.side === "buy" ? t("copyBuyTitle") : t("copySellTitle")} description={t("copyDesc", { label: signal.label })}>
        {!wallet.publicKey ? <WalletButton fullWidth /> : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <Field label={signal.side === "buy" ? t("youPaySol") : t("youSellToken")} htmlFor="ct-amount" hint={signal.side === "sell" && tokenBal.balance != null ? t("yourBalance", { amount: tok(tokenBal.balance, signal.decimals, locale) }) : undefined}>
              <Input id="ct-amount" inputMode="decimal" value={amount} disabled={busy === "sign"} onChange={(e) => { setAmount(e.target.value.replace(/[^\d.]/g, "")); setPreview(null); }} data-testid="copy-amount" />
            </Field>
            {signal.side === "sell" && tokenBal.balance === 0n && <Notice tone="warning">{t("nothingToSell")}</Notice>}
            <div className="flex justify-between gap-6 text-sm" data-testid="copy-mint"><span className="text-fg-muted">{facts.data ? <bdi>{facts.data.token.symbol}</bdi> : tt("outputMint")}</span><span className="truncate font-mono text-xs" dir="ltr">{signal.mint}</span></div>
            {unverified && <Notice tone="warning">{tt("unverifiedWarning")}</Notice>}
            {err && <Notice tone="negative">{err}</Notice>}
            {preview && (
              <dl className="space-y-1.5 text-sm">
                <div className="flex justify-between"><dt className="text-fg-muted">{t("youReceive")}</dt><dd className="tabular">≈ {signal.side === "buy" ? tok(preview.out, outDecimals, locale) : `${sol(preview.out, locale)} SOL`}</dd></div>
                <div className="flex justify-between"><dt className="text-fg-muted">{t("minReceived")}</dt><dd className="tabular">{signal.side === "buy" ? tok(preview.minOut, outDecimals, locale) : `${sol(preview.minOut, locale)} SOL`}</dd></div>
                {preview.priceImpactPct != null && <div className="flex justify-between" data-testid="copy-impact"><dt className="text-fg-muted">{tt("priceImpact")}</dt><dd className={cn("tabular", highImpact ? "text-negative" : impact > 1 ? "text-warning" : "")}>{impact < 0.01 ? "< 0.01" : impact.toFixed(2)}%</dd></div>}
                <div className="flex justify-between gap-4"><dt className="text-fg-muted">{t("route")}</dt><dd className="truncate text-end">{preview.route}</dd></div>
                <div className="flex justify-between"><dt className="text-fg-muted">{t("slippage")}</dt><dd>{signal.slippageBps / 100}%</dd></div>
                {preview.feeLamports > 0n && <div className="flex justify-between"><dt className="text-fg-muted">{tt("ozranFee", { pct: preview.feeBps / 100 })}</dt><dd className="tabular">{sol(preview.feeLamports, locale)} SOL</dd></div>}
              </dl>
            )}
            {highImpact && <label className="flex items-start gap-2 text-sm text-negative"><input type="checkbox" checked={impactOk} onChange={(e) => setImpactFor(e.target.checked ? preview : null)} className="mt-0.5" data-testid="copy-impact-yes" />{tt("impactAck", { pct: impact.toFixed(2) })}</label>}
            <p className="text-xs text-fg-subtle">{t("walletWillAsk")}</p>
            <Button variant="metal" size="lg" loading={!!busy} disabled={!preview || !impactOk || busy !== null} onClick={run} data-testid="copy-confirm">{busy === "sign" ? t("signing") : t("confirm")}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
