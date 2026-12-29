"use client";
/**
 * Automated copy trading with sells (Phase 5b): the user's own trading vault (program ozran-trading-vault, devnet).
 * Every step that touches funds or permissions is a transaction the user signs in their own wallet. The executor can
 * only swap inside the vault, within the limits the program enforces, and it never sells tokens the user deposited by
 * hand. The user can pause, revoke or withdraw everything at any time; withdrawing is never blocked.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useTxText } from "@/components/shell/use-tx-text";
import { botError } from "@/lib/notification-text";
import { runsElsewhere } from "@/lib/copy-trade/vault-owner";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { NATIVE_MINT, TOKEN_PROGRAM_ID, createCloseAccountInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { toast } from "sonner";
import { ExternalLink, Loader2, Repeat, TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/input";
import { ErrorState, Notice } from "@/components/ui/misc";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { useAuth } from "@/components/providers/auth-provider";
import { api } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-fetch";
import { sendWithWallet, confirmOrThrow } from "@/lib/client/send-tx";
import { TX_UNCONFIRMED } from "@/lib/client/tx-errors";
import { explorerUrl } from "@/lib/solana/constants";
import { parseAmount } from "@/lib/solana/token-builder";
import { fromBaseUnits, shortAddress } from "@/lib/utils";
import { AUTOMATION_DAYS, DEFAULT_AUTOMATION_DAYS } from "@/lib/swig/plan";
import { buildSwapIxs, findSolPools, quoteExactIn } from "@/lib/solana/cpmm";
import { SL_RANGE, TP_RANGE } from "@/lib/copy-trade/exits";
import {
  DEFAULT_DAILY_SELLS, MAX_DAILY_BUY_LAMPORTS, RULE_NO_FREEZE_AUTHORITY, RULE_NO_MINT_AUTHORITY, buildCreateVault, buildDepositSol,
  buildClosePosition, buildSetExecutor, buildSetPaused, buildSetPolicy, buildSetTerms, buildWithdraw, decodeFeeConfig, decodePosition,
  decodeTerms, decodeVault, exitFloorBps, positionAddress, vaultContext, type FeeConfigState, type TermsState, type VaultState,
} from "@/lib/vault/program";

type Exec = { id: string; side: string; mint: string; lamports: string; status: "PENDING" | "SKIPPED" | "SENT" | "CONFIRMED" | "FAILED"; reason: string | null; signature: string | null };
type Auto = { enabled: boolean; ownerWallet: string; lastRunAt: string | null; lastError: string | null; expiresAt: string | null; takeProfitBps: number | null; stopLossBps: number | null };
type Resp = { status: { available: boolean; executor: string | null; vaultProgram: string | null }; vault: { automation: Auto | null; executions: Exec[]; leaders?: { leader: string; buys: number; sells: number; spentLamports: string; realisedLamports: string }[] } };
type Holding = { mint: string; amount: bigint; decimals: number; cost: bigint | null; payer: PublicKey | null };

const sol = (v: string | bigint, locale: string) => Number(fromBaseUnits(v, 9)).toLocaleString(locale, { maximumFractionDigits: 4 });
const TONE: Record<Exec["status"], "positive" | "negative" | "neutral" | "warning"> = { CONFIRMED: "positive", SENT: "warning", PENDING: "neutral", SKIPPED: "neutral", FAILED: "negative" };
const MAX_TOKENS_PER_TX = 4;
/** One-click sell: the slippage the owner accepts on the sale (1 %). */
const SELL_SLIPPAGE_BPS = 100;
/** "50" → 5000 bps; "" → null (off); anything else → undefined (invalid). */
const pctToBps = (v: string, range: { min: number; max: number }): number | null | undefined => {
  if (v.trim() === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  const bps = Math.round(n * 100);
  return bps >= range.min && bps <= range.max ? bps : undefined;
};

export function VaultAutomation({ network }: { network: "devnet" | "mainnet" }) {
  const t = useTranslations("copyTrade.vault");
  const txText = useTxText();
  const ta = useTranslations("copyTrade.auto");
  const tr = useTranslations();
  const tsk = useTranslations("copyTrade.bot.skip");
  const locale = useLocale();
  const wallet = useWallet();
  const confirm = useConfirm();
  const { connection } = useConnection();
  const res = useApi<Resp>(`/api/copy-trade/automation?network=${network}`, { refreshMs: 30_000 });
  // Whose vault is shown: the wallet connected here, else the account's wallet that the bot runs for, else its default one.
  // Changing it on chain needs the wallet connected here (`locked`).
  const { key: mine, canSign } = useMyWallet();
  const { user } = useAuth();
  const runsFor = res.data?.vault?.automation?.ownerWallet;
  const botWallet = !canSign && runsFor && user?.wallets.some((w) => w.address === runsFor) ? runsFor : null;
  const owner = useMemo(() => (botWallet ? new PublicKey(botWallet) : mine), [botWallet, mine]);
  const c = useMemo(() => (owner ? vaultContext(network, owner) : null), [owner, network]);
  const [vault, setVault] = useState<VaultState | null | undefined>(undefined);
  const [wsol, setWsol] = useState(0n);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  // Stage C: the config's OZRAN fee and what this vault's owner accepted (null = not set yet).
  const [fee, setFee] = useState<FeeConfigState | null>(null);
  const [terms, setTerms] = useState<TermsState | null>(null);
  const [autoSell, setAutoSell] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [amount, setAmount] = useState("0.1");
  const [cap, setCap] = useState("0.5");
  const [perTrade, setPerTrade] = useState("0.1");
  const [days, setDays] = useState<number>(DEFAULT_AUTOMATION_DAYS);
  const [sells, setSells] = useState(true);
  const [sellsPerDay, setSellsPerDay] = useState(String(DEFAULT_DAILY_SELLS));
  const [floorPct, setFloorPct] = useState("0");
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");
  const exitsLoaded = useRef<string | null>(null);
  const floorLoaded = useRef<string | null>(null);
  const focusMint = useSearchParams().get("sell");

  const [unread, setUnread] = useState(false); // the chain did not answer: that is not "you have no vault"
  const reload = useCallback(async () => {
    if (!c) { setVault(undefined); return; }
    const [info, feeInfo, termsInfo] = await connection.getMultipleAccountsInfo([c.vault, c.feeConfig, c.terms], "confirmed");
    setUnread(false);
    setFee(feeInfo ? decodeFeeConfig(Uint8Array.from(feeInfo.data)) : null);
    const tm = termsInfo ? decodeTerms(Uint8Array.from(termsInfo.data)) : null;
    setTerms(tm);
    // Only when what the chain holds has changed: a refresh must not undo a tick that is not saved yet.
    const floorNow = `${c.vault.toBase58()}:${tm?.exitFloorBps ?? 0}`;
    if (floorLoaded.current !== floorNow) { floorLoaded.current = floorNow; setAutoSell((tm?.exitFloorBps ?? 0) > 0); }
    if (!info) { setVault(null); setWsol(0n); setHoldings([]); return; }
    setVault(decodeVault(Uint8Array.from(info.data)));
    const toks = await connection.getParsedTokenAccountsByOwner(c.vault, { programId: TOKEN_PROGRAM_ID }, "confirmed");
    let w = 0n;
    const hs: Holding[] = [];
    for (const a of toks.value) {
      const i = a.account.data.parsed.info as { mint: string; tokenAmount: { amount: string; decimals: number } };
      const n = BigInt(i.tokenAmount.amount);
      if (i.mint === NATIVE_MINT.toBase58()) { w = n; continue; }
      if (n === 0n) continue;
      const p = await connection.getAccountInfo(positionAddress(c.programId, c.vault, new PublicKey(i.mint)), "confirmed");
      const pos = p ? decodePosition(Uint8Array.from(p.data)) : null;
      hs.push({ mint: i.mint, amount: n, decimals: i.tokenAmount.decimals, cost: pos?.cost ?? null, payer: pos?.payer ?? null });
    }
    setWsol(w);
    setHoldings(hs);
  }, [c, connection]);

  useEffect(() => {
    let live = true;
    // What is shown belongs to one wallet: if the read for the next one fails, the one before must not stay.
    const id = setTimeout(() => { setVault(undefined); setUnread(false); reload().catch(() => { if (live) setUnread(true); }); }, 0);
    return () => { live = false; clearTimeout(id); };
  }, [reload, network]);

  const run = async (label: string, build: () => TransactionInstruction[], after?: () => Promise<unknown>): Promise<boolean> => {
    setBusy(label);
    try {
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, build());
      await confirmOrThrow(connection, signature, lastValidBlockHeight);
      if (after) await after();
      toast.success(ta("done"), { action: { label: ta("view"), onClick: () => window.open(explorerUrl("tx", signature, network), "_blank", "noopener") } });
      return true;
    } catch (e) {
      const m = (e as Error).message;
      if (m === TX_UNCONFIRMED) setAmount(""); // it may still arrive: one more tap must not deposit twice (BUG-105)
      toast.error(m === "INSUFFICIENT_FUNDS" ? ta("noFunds") : txText(m));
      return false;
    } finally {
      setBusy(null);
      await reload().catch(() => {});
      res.refresh();
    }
  };

  const st = res.data?.status;
  const auto = res.data?.vault.automation;
  // Show the saved thresholds once per load of the automation (not on every 30 s refresh, which would undo typing).
  useEffect(() => {
    if (!auto) return;
    const key = `${auto.takeProfitBps}:${auto.stopLossBps}`;
    if (exitsLoaded.current === key) return;
    exitsLoaded.current = key;
    const id = setTimeout(() => {
      setTp(auto.takeProfitBps == null ? "" : String(auto.takeProfitBps / 100));
      setSl(auto.stopLossBps == null ? "" : String(auto.stopLossBps / 100));
    }, 0);
    return () => clearTimeout(id);
  }, [auto]);
  const tpBps = pctToBps(tp, TP_RANGE), slBps = pctToBps(sl, SL_RANGE);
  // The floor the program will enforce for self-exits: derived from the levels, 0 when automatic selling is off.
  const wantFloor = autoSell && typeof tpBps !== "undefined" && typeof slBps !== "undefined" ? exitFloorBps(tpBps, slBps) : 0;
  const saveExits = async () => {
    setBusy("exits");
    try {
      await api("/api/copy-trade/automation", { method: "PATCH", json: { network, takeProfitBps: tpBps, stopLossBps: slBps } });
      exitsLoaded.current = `${tpBps}:${slBps}`;
      res.refresh();
    } catch (e) { toast.error(txText(e)); setBusy(null); return; }
    // A changed self-exit floor needs the owner's signature (the fee ceiling they accepted stays as it is).
    if (owner && c && terms && terms.exitFloorBps !== wantFloor) {
      await run("exits", () => [buildSetTerms(c, owner, terms.maxFeeBps, wantFloor)]);
      return;
    }
    toast.success(t("exitsSaved"));
    setBusy(null);
  };
  /**
   * One-click sell (option b): move the tokens from the vault to the owner's wallet and sell them for SOL in the same
   * transaction, signed once by the owner. Devnet: the deepest Raydium CPMM pool. The owner sees the quote first.
   */
  const sellNow = async (h: Holding) => {
    if (!owner || !c) return;
    setBusy(`sell-${h.mint}`);
    let ixs: TransactionInstruction[];
    try {
      const [state] = await findSolPools(connection, new PublicKey(h.mint), "devnet");
      const q = state ? quoteExactIn(state, "sell", h.amount, SELL_SLIPPAGE_BPS) : null;
      if (!state || !q) { toast.error(t("noPool")); setBusy(null); return; }
      const ok = await confirm({ action: t("sellNow"), text: t("sellConfirm", { amount: Number(fromBaseUnits(h.amount, h.decimals)).toLocaleString(locale, { maximumFractionDigits: 4 }), sol: sol(q.out, locale), min: sol(q.minOut, locale) }) });
      if (!ok) { setBusy(null); return; }
      ixs = [...buildWithdraw(c, owner, new PublicKey(h.mint), h.amount), ...buildSwapIxs({ owner, state, side: "sell", amountIn: h.amount, minOut: q.minOut })];
    } catch (e) { toast.error(txText(e)); setBusy(null); return; }
    await run(`sell-${h.mint}`, () => ixs);
  };
  const executor = st?.executor ? new PublicKey(st.executor) : null;
  const lam = (v: string) => parseAmount(v, 9) ?? 0n;
  const capL = lam(cap), perL = lam(perTrade), spd = Number(sellsPerDay), floor = Number(floorPct);
  const feePct = fee ? String(fee.feeBps / 100) : "—";
  const formErr = capL <= 0n ? "capZero" : capL > MAX_DAILY_BUY_LAMPORTS ? "capTooHigh" : perL <= 0n || perL > capL ? "perTrade"
    : sells && (!Number.isInteger(spd) || spd < 1 || spd > 50) ? "sellsPerDay" : !Number.isFinite(floor) || floor < 0 || floor > 100 ? "floor" : null;
  const authorised = !!(vault && executor && vault.executor.equals(executor));
  // One vault automation per account: it runs the vault of the wallet that turned it on. Another connected wallet sees
  // its own vault here, so say which wallet the bot runs for, and ask before moving it.
  const elsewhere = runsElsewhere(auto, owner?.toBase58() ?? null);
  const running = !!(auto?.enabled && authorised && !vault?.paused && !elsewhere);

  const enable = () => api("/api/copy-trade/automation", { method: "POST", json: { kind: "vault", network, ownerWallet: owner!.toBase58(), days } });
  const disable = () => api(`/api/copy-trade/automation?network=${network}&kind=vault`, { method: "DELETE" });
  const turnOn = () => {
    const nowSec = BigInt(Math.floor(Date.now() / 1000));
    const policy = {
      maxBuy: perL, dailyBuyCap: capL, dailySellCount: sells ? spd : 0, allowSells: sells,
      expiresAt: nowSec + BigInt(days) * 86_400n, sellFloorBps: Math.round(floor * 100), mintRules: RULE_NO_FREEZE_AUTHORITY | RULE_NO_MINT_AUTHORITY,
    };
    // Stage C: accept exactly the fee shown (a later rise stops automation until accepted again); keep the self-exit floor.
    const keepFloor = terms?.exitFloorBps ?? 0;
    return [
      buildSetPolicy(c!, owner!, policy), ...(authorised ? [] : [buildSetExecutor(c!, owner!, executor!)]), ...(vault?.paused ? [buildSetPaused(c!, owner!, false)] : []),
      buildSetTerms(c!, owner!, fee!.feeBps, keepFloor),
    ];
  };
  const withdrawSol = (n: bigint) => {
    const ownerWsol = getAssociatedTokenAddressSync(NATIVE_MINT, owner!);
    // Withdraw WSOL to the owner's own WSOL account, then unwrap it to SOL.
    return [...buildWithdraw(c!, owner!, NATIVE_MINT, n), createCloseAccountInstruction(ownerWsol, owner!, owner!)];
  };
  /** Everything: a transaction holds a few tokens, so a fuller vault asks for more than one signature. */
  const withdrawAll = async () => {
    const all = holdings;
    for (let i = 0; i === 0 || i < all.length; i += MAX_TOKENS_PER_TX) {
      const done = await run("all", () => [
        ...(i === 0 && wsol > 0n ? withdrawSol(wsol) : []),
        ...all.slice(i, i + MAX_TOKENS_PER_TX).flatMap((h) => buildWithdraw(c!, owner!, new PublicKey(h.mint), h.amount)),
      ]);
      if (!done) return;
    }
  };

  const locked = !!busy || !canSign;
  if (!res.data || !st?.vaultProgram) return null; // not deployed on this network (mainnet): nothing to show

  return (
    <Card className="mb-6 p-4" data-testid="vault-automation">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Repeat className="size-4 text-accent" /> {t("title")}</h2>
        {running ? <Badge tone="positive">{ta("running")}</Badge> : <Badge>{ta("off")}</Badge>}
      </div>
      <Notice tone="signal" className="mb-2">{t("explain")}</Notice>
      <Notice tone="warning" icon={<TriangleAlert className="size-4" />} className="mb-3">{t("risk")}</Notice>
      {elsewhere && <div data-testid="vault-elsewhere"><Notice tone="warning" className="mb-3">{t("elsewhere", { wallet: shortAddress(auto!.ownerWallet) })}</Notice></div>}

      {!st.available ? <Notice tone="warning">{ta("unavailable")}</Notice> : !owner || (vault === null && !canSign) ? <WalletButton /> : vault === undefined && unread ? <ErrorState message={tr("common.unavailable")} onRetry={() => void reload().catch(() => {})} /> : vault === undefined ? <Loader2 className="size-4 animate-spin" /> : vault === null ? (
        <Button disabled={locked} onClick={() => run("create", () => [buildCreateVault(c!, owner)])} data-testid="vault-create">
          {busy === "create" && <Loader2 className="animate-spin" />} {t("create")}
        </Button>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-fg-muted">{t("vault")}</dt>
            <dd className="text-end"><a className="inline-flex items-center gap-1 hover:text-accent" href={explorerUrl("address", c!.vault.toBase58(), network)} target="_blank" rel="noopener noreferrer">{shortAddress(c!.vault.toBase58())} <ExternalLink className="size-3" /></a></dd>
            <dt className="text-fg-muted">{ta("balance")}</dt><dd className="tabular text-end">{sol(wsol, locale)} SOL</dd>
            {vault.policy.maxBuy > 0n && <>
              <dt className="text-fg-muted">{ta("cap")}</dt><dd className="tabular text-end">{sol(vault.policy.dailyBuyCap, locale)} SOL</dd>
              <dt className="text-fg-muted">{ta("perTrade")}</dt><dd className="tabular text-end">{sol(vault.policy.maxBuy, locale)} SOL</dd>
              <dt className="text-fg-muted">{t("sells")}</dt><dd className="text-end">{vault.policy.allowSells ? t("sellsOn", { count: vault.policy.dailySellCount }) : t("sellsOff")}</dd>
              <dt className="text-fg-muted">{t("floor")}</dt><dd className="text-end">{vault.policy.sellFloorBps ? `${vault.policy.sellFloorBps / 100}%` : t("floorOff")}</dd>
              <dt className="text-fg-muted">{ta("until")}</dt><dd className="text-end">{new Date(Number(vault.policy.expiresAt) * 1000).toLocaleString(locale)}</dd>
            </>}
            <dt className="text-fg-muted">{t("fee")}</dt><dd className="text-end" data-testid="vault-fee">{fee ? t("feeValue", { pct: feePct }) : "—"}</dd>
            {terms && <><dt className="text-fg-muted">{t("autoSellRow")}</dt><dd className="text-end">{terms.exitFloorBps > 0 ? t("autoSellOn", { pct: terms.exitFloorBps / 100 }) : t("autoSellOff")}</dd></>}
            {vault.paused && <><dt className="text-fg-muted">{t("state")}</dt><dd className="text-end">{t("paused")}</dd></>}
            {auto && <><dt className="text-fg-muted">{ta("lastRun")}</dt><dd className="text-end">{auto.lastRunAt ? new Date(auto.lastRunAt).toLocaleString(locale) : "—"}</dd></>}
          </dl>
          {auto?.lastError && <Notice tone="negative">{botError(tr, auto.lastError)}</Notice>}

          {!canSign && <WalletButton />}
          <div className="flex flex-wrap items-end gap-2">
            <Field label={ta("amount")} className="w-32"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Button variant="secondary" disabled={locked || lam(amount) <= 0n} onClick={() => run("deposit", () => buildDepositSol(c!, owner, lam(amount)))}>{busy === "deposit" && <Loader2 className="animate-spin" />} {ta("deposit")}</Button>
            <Button variant="secondary" disabled={locked || lam(amount) <= 0n || lam(amount) > wsol} onClick={() => run("withdraw", () => withdrawSol(lam(amount)))}>{busy === "withdraw" && <Loader2 className="animate-spin" />} {ta("withdraw")}</Button>
            <Button variant="secondary" disabled={locked || (wsol === 0n && holdings.length === 0)} onClick={() => void withdrawAll()} data-testid="vault-withdraw-all">{busy === "all" && <Loader2 className="animate-spin" />} {t("withdrawAll")}</Button>
          </div>

          {!running ? (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <Field label={ta("capLabel")} className="w-32"><Input inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} /></Field>
                <Field label={ta("perTradeLabel")} className="w-32"><Input inputMode="decimal" value={perTrade} onChange={(e) => setPerTrade(e.target.value)} /></Field>
                <Field label={ta("runFor")} className="w-32">
                  <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>{AUTOMATION_DAYS.map((d) => <option key={d} value={d}>{ta("days", { count: d })}</option>)}</Select>
                </Field>
                <Field label={t("sells")} className="w-32">
                  <Select value={sells ? "on" : "off"} onChange={(e) => setSells(e.target.value === "on")} data-testid="vault-sells"><option value="on">{t("copySells")}</option><option value="off">{t("buysOnly")}</option></Select>
                </Field>
                {sells && <Field label={t("sellsPerDay")} className="w-28"><Input inputMode="numeric" value={sellsPerDay} onChange={(e) => setSellsPerDay(e.target.value)} /></Field>}
                {sells && <Field label={t("floorLabel")} className="w-28"><Input inputMode="decimal" value={floorPct} onChange={(e) => setFloorPct(e.target.value)} /></Field>}
              </div>
              {sells && <p className="text-xs text-fg-muted">{t("floorNote")}</p>}
              {formErr && <p className="text-xs text-negative">{formErr === "sellsPerDay" || formErr === "floor" ? t(`err.${formErr}`) : ta(`err.${formErr}`)}</p>}
              {!fee && <Notice tone="warning">{t("feeMissing")}</Notice>}
              {fee && <p className="text-xs text-fg-muted" data-testid="vault-fee-note">{t("feeNote", { pct: feePct })}</p>}
              <Button disabled={locked || !!formErr || !executor || !fee} onClick={async () => { if (elsewhere && !(await confirm({ text: t("moveConfirm", { wallet: shortAddress(auto!.ownerWallet) }), action: ta("turnOn") }))) return; void run("on", turnOn, enable); }} data-testid="vault-turn-on">
                {busy === "on" && <Loader2 className="animate-spin" />} {ta("turnOn")}
              </Button>
              <p className="text-xs text-fg-muted">{t("turnOnNote", { executor: executor ? shortAddress(executor.toBase58()) : "—" })}</p>
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <Button variant="secondary" disabled={locked} onClick={() => run("pause", () => [buildSetPaused(c!, owner, true)], disable)}>{busy === "pause" && <Loader2 className="animate-spin" />} {ta("pause")}</Button>
              <Button variant="danger" disabled={locked} onClick={() => run("revoke", () => [buildSetExecutor(c!, owner, PublicKey.default)], disable)}>{busy === "revoke" && <Loader2 className="animate-spin" />} {t("revoke")}</Button>
            </div>
          )}

          {auto && (
            <div className="space-y-2" data-testid="vault-exits">
              <h3 className="text-sm font-medium">{t("exits")}</h3>
              <p className="text-xs text-fg-muted">{t("exitsNote")}</p>
              <div className="flex flex-wrap items-end gap-2">
                <Field label={t("tpLabel")} className="w-32"><Input inputMode="decimal" placeholder={t("off")} value={tp} onChange={(e) => setTp(e.target.value)} /></Field>
                <Field label={t("slLabel")} className="w-32"><Input inputMode="decimal" placeholder={t("off")} value={sl} onChange={(e) => setSl(e.target.value)} /></Field>
                <Button variant="secondary" disabled={!!busy || (!canSign && !!terms && terms.exitFloorBps !== wantFloor) || tpBps === undefined || slBps === undefined} onClick={saveExits}>{busy === "exits" && <Loader2 className="animate-spin" />} {t("exitsSave")}</Button>
              </div>
              {terms && (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={autoSell} onChange={(e) => setAutoSell(e.target.checked)} data-testid="vault-auto-sell" />
                  <span>{t("autoSell")}<span className="block text-xs text-fg-muted">{t("autoSellNote")}</span></span>
                </label>
              )}
              {(tpBps === undefined || slBps === undefined) && <p className="text-xs text-negative">{t("exitsRange")}</p>}
            </div>
          )}

          {holdings.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-medium">{t("positions")}</h3>
              <ul className="space-y-1 text-sm">
                {holdings.map((h) => (
                  <li key={h.mint} className={`flex flex-wrap items-center justify-between gap-2 ${focusMint === h.mint ? "rounded-lg ring-2 ring-accent p-1" : ""}`} ref={(el) => { if (el && focusMint === h.mint) el.scrollIntoView({ block: "center" }); }}>
                    <span className="tabular">
                      {Number(fromBaseUnits(h.amount, h.decimals)).toLocaleString(locale, { maximumFractionDigits: 4 })} · {shortAddress(h.mint)}
                      {h.cost != null && <span className="text-fg-muted"> · {t("cost", { sol: sol(h.cost, locale) })}</span>}
                      {h.cost == null && <span className="text-fg-muted"> · {t("manual")}</span>}
                    </span>
                    <span className="flex gap-2">
                      {network === "devnet" && <Button size="sm" disabled={locked} onClick={() => sellNow(h)} data-testid="vault-sell-now">{busy === `sell-${h.mint}` && <Loader2 className="animate-spin" />} {t("sellNow")}</Button>}
                      <Button size="sm" variant="secondary" disabled={locked} onClick={() => run(`tok-${h.mint}`, () => buildWithdraw(c!, owner, new PublicKey(h.mint), h.amount))}>{ta("moveToWallet")}</Button>
                      {h.payer && <Button size="sm" variant="ghost" disabled={locked} data-testid="vault-release" onClick={async () => { if (await confirm({ text: t("releaseConfirm"), action: t("release"), danger: true })) void run(`rel-${h.mint}`, () => [buildClosePosition(c!, owner, new PublicKey(h.mint), h.payer!)]); }}>{t("release")}</Button>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!!res.data.vault.leaders?.length && (
            <div>
              <h3 className="mb-1 text-sm font-medium">{t("byLeader")}</h3>
              <p className="mb-2 text-xs text-fg-muted">{t("byLeaderNote")}</p>
              <ul className="space-y-1 text-xs">
                {res.data.vault.leaders.map((l) => {
                  const r = BigInt(l.realisedLamports);
                  return (
                    <li key={l.leader} className="flex flex-wrap items-center gap-2">
                      <span className="font-mono" dir="ltr">{shortAddress(l.leader)}</span>
                      <span className="text-fg-muted">{t("leaderTrades", { buys: l.buys, sells: l.sells })}</span>
                      <span className="tabular text-fg-muted">{t("leaderSpent", { sol: sol(l.spentLamports, locale) })}</span>
                      <span className={`tabular ${r > 0n ? "text-positive" : r < 0n ? "text-negative" : "text-fg-muted"}`} dir="ltr">{r > 0n ? "+" : r < 0n ? "−" : ""}{sol(r < 0n ? -r : r, locale)} SOL</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {!!res.data.vault.executions.length && (
            <div>
              <h3 className="mb-1 text-sm font-medium">{ta("history")}</h3>
              <ul className="space-y-1 text-xs">
                {res.data.vault.executions.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2">
                    <Badge tone={TONE[x.status]}>{ta(`status.${x.status}`)}</Badge>
                    <span>{x.side === "sell" ? t("sold") : t("bought")}</span>
                    <span>{shortAddress(x.mint)}</span>
                    {x.lamports !== "0" && <span className="tabular">{sol(x.lamports, locale)} SOL</span>}
                    {x.reason && <span className="text-fg-muted">{/^[a-zA-Z]+$/.test(x.reason) && tsk.has(x.reason) ? tsk(x.reason) : x.reason}</span>}
                    {x.signature && <a className="inline-flex items-center gap-1 hover:text-accent" href={explorerUrl("tx", x.signature, network)} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-3" /></a>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
