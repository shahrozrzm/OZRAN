"use client";
import { useTxText } from "@/components/shell/use-tx-text";
import { assertBakedTreasury } from "@/lib/fee-treasuries";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { toast } from "sonner";
import { ExternalLink, FlaskConical, Flame, Layers, RefreshCw, ScanSearch, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { WalletButton } from "@/components/shell/wallet-button";
import { useRecordTrade } from "./use-record-trade";
import { SigningNotes } from "@/components/shell/signing-notes";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { EmergencyNotice, useEmergency } from "@/components/shell/use-emergency";
import { sendWithWallet, waitForConfirmation } from "@/lib/client/send-tx";
import { buildBurnLpIxs, buildCreatePoolIxs, buildSwapIxs, findSolPools, lpStatus, pickCreateConfig, poolNetworkCost, quoteExactIn, type PoolState } from "@/lib/solana/cpmm";
import { useNetwork } from "@/components/providers/network-provider";
import { Link } from "@/i18n/navigation";
import { parseAmount } from "@/lib/solana/token-builder";
import { explorerUrl, NATIVE_MINT } from "@/lib/solana/constants";
import { withPriority } from "@/lib/solana/simulate";
import { fromBaseUnits, shortAddress, cn } from "@/lib/utils";
import { useTokenBalance } from "./use-balance";
import { AmountPresets } from "./amount-presets";
import { useApi } from "@/lib/client/use-fetch";
import { poolSwapFee, reserveFeeBps, RENT_MIN_FALLBACK, type SwapFeeConfig } from "@/lib/trade/swap-fee";
import { FeeNote } from "./fee-note";

type Side = "buy" | "sell";
type MintInfo = { mint: PublicKey; program: PublicKey; decimals: number };
type WalletToken = { mint: string; amount: bigint; decimals: number };
const FEE_RESERVE = 10_000_000n; // keep 0.01 SOL for network fees and rent

const fmt = (v: bigint, decimals: number, locale: string) => {
  const n = Number(fromBaseUnits(v, decimals));
  return n.toLocaleString(locale, { maximumFractionDigits: n >= 1 ? Math.min(6, decimals) : Math.min(decimals, 9) });
};

/**
 * Trading against Raydium CPMM pools on the selected network: find a SOL pool for any token, buy or
 * sell, create the pool when none exists, and burn LP tokens to make liquidity permanent.
 * Every transaction is simulated, reviewed and signed by the user. Nothing is custodied.
 */
export function DevnetTrade(props: { initialMint?: string }) {
  return <PoolTrade {...props} />;
}

const HIGH_IMPACT = 15;

export function PoolTrade({ initialMint }: { initialMint?: string }) {
  const tradingPaused = useEmergency("trading").paused;
  const t = useTranslations("devnetTrade");
  const txText = useTxText();
  const recordTrade = useRecordTrade();
  const tTrade = useTranslations("trade");
  const locale = useLocale();
  const { network } = useNetwork();
  const net = network === "mainnet" ? "mainnet" : "devnet";
  const netName = net === "mainnet" ? "Solana Mainnet" : "Solana Devnet";
  const wallet = useWallet();
  const { key: mine } = useMyWallet();
  const { connection } = useConnection();
  const [mintInput, setMintInput] = useState(initialMint ?? "");
  const [lp, setLp] = useState<{ burnedPct: number; mine: bigint } | null>(null);
  const [burnAck, setBurnAck] = useState(false);
  const [mint, setMint] = useState<MintInfo | null>(null);
  const [pools, setPools] = useState<PoolState[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [walletTokens, setWalletTokens] = useState<WalletToken[]>([]);
  const [side, setSide] = useState<Side>("buy");
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(100);
  const [review, setReview] = useState<"swap" | "create" | "burn" | null>(null);
  const [impactFor, setImpactFor] = useState<unknown>(null); // the quote whose price impact was accepted
  const [busy, setBusy] = useState(false);
  const [lastSig, setLastSig] = useState<string | null>(null);
  const [createSol, setCreateSol] = useState("");
  const [createTok, setCreateTok] = useState("");
  const [createFee, setCreateFee] = useState<bigint | null>(null);

  const solBal = useTokenBalance(mine ? NATIVE_MINT : null);
  const tokBal = useTokenBalance(mint && mine ? mint.mint.toBase58() : null);
  const pool = pools?.[0] ?? null;
  // OZRAN swap fee (rate and treasury come from the server; the same rule as Jupiter swaps). Shown before review and
  // added to the transaction as one separate SOL transfer, so a failed trade never pays it.
  const { data: feeCfg } = useApi<SwapFeeConfig>(`/api/trade/fee?network=${net}`);
  // What the fee wallet can take: only a nearly empty one makes the network's present minimum balance matter.
  const [feeWallet, setFeeWallet] = useState<{ treasuryBalance: bigint | null; rentMin?: bigint }>({ treasuryBalance: null });
  useEffect(() => {
    const tr = feeCfg?.fee?.treasury;
    if (!tr) return;
    let live = true;
    void (async () => {
      const treasuryBalance = BigInt(await connection.getBalance(new PublicKey(tr), "confirmed"));
      const rentMin = treasuryBalance < RENT_MIN_FALLBACK ? await connection.getMinimumBalanceForRentExemption(0).then(BigInt, () => undefined) : undefined;
      if (live) setFeeWallet({ treasuryBalance, rentMin });
    })().catch(() => {});
    return () => { live = false; };
  }, [connection, feeCfg]);

  const tokensSeq = useRef(0);
  const loadWalletTokens = useCallback(async () => {
    const id = ++tokensSeq.current; // a slow answer for the previous wallet must not replace this one's
    if (!mine) return setWalletTokens([]);
    try {
      const lists = await Promise.all([TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map((programId) => connection.getParsedTokenAccountsByOwner(mine, { programId }, "confirmed")));
      const out: WalletToken[] = [];
      for (const a of lists.flatMap((l) => l.value)) {
        const info = (a.account.data.parsed as { info: { mint: string; tokenAmount: { amount: string; decimals: number } } }).info;
        if (info.mint === NATIVE_MINT || info.tokenAmount.amount === "0") continue;
        out.push({ mint: info.mint, amount: BigInt(info.tokenAmount.amount), decimals: info.tokenAmount.decimals });
      }
      if (id === tokensSeq.current) setWalletTokens(out.slice(0, 12));
    } catch { if (id === tokensSeq.current) setWalletTokens([]); }
  }, [connection, mine]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- token list is read from the RPC (external system)
  useEffect(() => { void loadWalletTokens(); }, [loadWalletTokens]);

  const loadSeq = useRef(0);
  const load = useCallback(async (value: string) => {
    const id = ++loadSeq.current; // a slow answer for another token or network must not replace this one
    setError(null);
    setPools(null);
    setMint(null);
    setLastSig(null);
    let key: PublicKey;
    try { key = new PublicKey(value.trim()); } catch { setError(t("invalidMint")); return; }
    if (key.toBase58() === NATIVE_MINT) { setError(t("pickOtherThanSol")); return; }
    setLoading(true);
    try {
      const info = await connection.getAccountInfo(key, "confirmed");
      if (id !== loadSeq.current) return;
      if (!info || (!info.owner.equals(TOKEN_PROGRAM_ID) && !info.owner.equals(TOKEN_2022_PROGRAM_ID)) || info.data.length < 82) { setError(t("notAMint", { network: netName })); return; }
      setMint({ mint: key, program: info.owner, decimals: info.data[44] });
      const found = await findSolPools(connection, key, net);
      if (id === loadSeq.current) setPools(found);
    } catch (e) {
      if (id === loadSeq.current) setError(t("loadFailed", { reason: (e as Error).message.slice(0, 120) }));
    } finally { if (id === loadSeq.current) setLoading(false); }
  }, [connection, t, net, netName]);

  // A mint passed in the URL (e.g. from the token page) is loaded once a wallet is known.
  const autoLoaded = useRef(false);
  useEffect(() => {
    if (!initialMint || autoLoaded.current || !mine) return;
    autoLoaded.current = true;
    void load(initialMint);
  }, [initialMint, mine, load]);

  // Switching network invalidates the loaded pool.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when the external network changes
  useEffect(() => { loadSeq.current++; setLoading(false); setPools(null); setMint(null); setLp(null); }, [net]);

  const refreshPool = useCallback(async () => {
    // Called after a transaction is done: a failed read here must not be shown as a failed transaction.
    if (mint) await findSolPools(connection, mint.mint, net).then(setPools).catch(() => {});
    void solBal.refresh();
    void tokBal.refresh();
  }, [connection, mint, solBal, tokBal, net]);

  // LP status (share burned, and the user's own LP) is read from the chain.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the share read for the previous wallet must not be burnable by this one
    setLp((l) => (l && l.mine > 0n ? { ...l, mine: 0n } : l));
    if (!pool) return;
    let live = true;
    void (async () => {
      try {
        const st = await lpStatus(connection, pool.pool);
        let own = 0n;
        if (mine) {
          const r = await connection.getParsedTokenAccountsByOwner(mine, { mint: pool.pool.lpMint }, "confirmed");
          own = r.value.reduce((s, a) => s + BigInt((a.account.data.parsed as { info: { tokenAmount: { amount: string } } }).info.tokenAmount.amount), 0n);
        }
        if (live) setLp({ burnedPct: st.burnedPct, mine: own });
      } catch { if (live) setLp(null); }
    })();
    return () => { live = false; };
  }, [connection, pool, mine]);

  // Pool creation fee comes from the on-chain AMM config, not a hardcoded value.
  useEffect(() => {
    if (!mint || (pools && pools.length)) return;
    let live = true;
    void pickCreateConfig(connection, mint.mint, net).then((c) => { if (live && c) setCreateFee(c.createPoolFee); }).catch(() => {});
    return () => { live = false; };
  }, [connection, mint, pools, net]);

  const inDecimals = side === "buy" ? 9 : mint?.decimals ?? 0;
  const amountIn = useMemo(() => (amount ? parseAmount(amount, inDecimals) : null), [amount, inDecimals]);
  const quote = useMemo(() => (pool && amountIn ? quoteExactIn(pool, side, amountIn, slippage) : null), [pool, amountIn, side, slippage]);
  const impactOk = !quote || quote.priceImpactPct <= HIGH_IMPACT || impactFor === quote;
  const ozranFee = quote && feeCfg?.fee ? poolSwapFee({ side, amountIn: quote.amountIn, quotedOut: quote.out, bps: feeCfg.fee.bps, ...feeWallet }) : 0n;
  const inBalance = side === "buy" ? solBal.balance : tokBal.balance;
  const insufficient = amountIn != null && inBalance != null && amountIn + (side === "buy" ? ozranFee : 0n) > (side === "buy" ? (inBalance > FEE_RESERVE ? inBalance - FEE_RESERVE : 0n) : inBalance);

  const createSolAmt = createSol ? parseAmount(createSol, 9) : null;
  const createTokAmt = mint && createTok ? parseAmount(createTok, mint.decimals) : null;
  const createInsufficient =
    (createSolAmt != null && solBal.balance != null && createSolAmt + (createFee ?? 0n) + FEE_RESERVE * 3n > solBal.balance) ||
    (createTokAmt != null && tokBal.balance != null && createTokAmt > tokBal.balance);

  function errorText(m: string) {
    if (/reject/i.test(m) && !m.startsWith("TX_REJECTED")) return t("rejected");
    if (m === "INSUFFICIENT_FUNDS") return t("insufficientFunds");
    return txText(m);
  }

  async function executeSwap() {
    if (!wallet.publicKey || !pool || !quote) return;
    setBusy(true);
    try {
      // Re-read the pool right before signing so the minimum output reflects current reserves.
      const fresh = (await findSolPools(connection, pool.pool.mint0.toBase58() === NATIVE_MINT ? pool.pool.mint1 : pool.pool.mint0, net)).find((p) => p.pool.address.equals(pool.pool.address)) ?? pool;
      const q = quoteExactIn(fresh, side, quote.amountIn, slippage);
      if (!q) throw new Error(t("noQuote"));
      if (q.minOut * 100n < quote.minOut * 98n) { setPools([fresh]); throw new Error("TX_REJECTED: The price moved since you confirmed; review the new quote"); }
      const ixs = buildSwapIxs({ owner: wallet.publicKey, state: fresh, side, amountIn: q.amountIn, minOut: q.minOut });
      // The fee follows the fresh quote, but never exceeds what was shown in review (a sell quote can only move a little).
      const cfg = feeCfg?.fee;
      const fee = cfg ? poolSwapFee({ side, amountIn: q.amountIn, quotedOut: q.out, bps: cfg.bps, ...feeWallet }) : 0n;
      const charged = fee > ozranFee ? ozranFee : fee;
      if (cfg && charged > 0n) assertBakedTreasury(cfg.treasury);
      if (cfg && charged > 0n) ixs.push(SystemProgram.transfer({ fromPubkey: wallet.publicKey, toPubkey: new PublicKey(cfg.treasury), lamports: charged }));
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, withPriority(ixs, net));
      setReview(null);
      toast.info(t("submitted"));
      const ok = await waitForConfirmation(connection, signature, lastValidBlockHeight);
      setLastSig(signature);
      if (ok) toast.success(side === "buy" ? t("bought") : t("sold"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", signature, net), "_blank", "noopener") } });
      else toast.warning(t("pending"));
      // The server writes the fee receipt (for everybody) and the history (signed in) from the confirmed transaction.
      if (ok) void recordTrade(signature, net);
      setAmount("");
      await refreshPool();
    } catch (e) {
      toast.error(errorText((e as Error).message));
    } finally { setBusy(false); }
  }

  /** The review always shows the pool's price: when it could not be read earlier, it is read now. */
  async function reviewCreate() {
    if (!mint) return;
    if (createFee != null) return setReview("create");
    setBusy(true);
    try {
      const config = await pickCreateConfig(connection, mint.mint, net);
      if (!config) throw new Error(t("noConfig"));
      setCreateFee(config.createPoolFee);
      setReview("create");
    } catch (e) {
      toast.error(errorText((e as Error).message));
    } finally { setBusy(false); }
  }

  async function executeCreate() {
    if (!wallet.publicKey || !mint || !createSolAmt || !createTokAmt) return;
    setBusy(true);
    try {
      // First AMM config whose pool for this pair does not exist yet and that allows pool creation.
      const config = await pickCreateConfig(connection, mint.mint, net);
      if (!config) throw new Error(t("noConfig"));
      // Never charge more than the review showed: show the new amount and let the user confirm again.
      if (config.createPoolFee !== createFee) { setCreateFee(config.createPoolFee); toast.warning(t("createFee", { fee: fmt(config.createPoolFee, 9, locale) })); return; }
      const { ixs } = buildCreatePoolIxs({ owner: wallet.publicKey, config, tokenMint: mint.mint, tokenProgram: mint.program, solAmount: createSolAmt, tokenAmount: createTokAmt });
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, withPriority(ixs, net));
      setReview(null);
      toast.info(t("submitted"));
      const ok = await waitForConfirmation(connection, signature, lastValidBlockHeight);
      setLastSig(signature);
      if (ok) toast.success(t("poolCreated"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", signature, net), "_blank", "noopener") } });
      else toast.warning(t("pending"));
      setCreateSol("");
      setCreateTok("");
      await refreshPool();
    } catch (e) {
      toast.error(errorText((e as Error).message));
    } finally { setBusy(false); }
  }

  async function executeBurn() {
    if (!wallet.publicKey || !pool || !lp?.mine) return;
    setBusy(true);
    try {
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, withPriority(buildBurnLpIxs({ owner: wallet.publicKey, pool: pool.pool, amount: lp.mine }), net));
      setReview(null);
      setBurnAck(false);
      toast.info(t("submitted"));
      const ok = await waitForConfirmation(connection, signature, lastValidBlockHeight);
      setLastSig(signature);
      if (ok) toast.success(t("lpBurnedToast"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", signature, net), "_blank", "noopener") } });
      else toast.warning(t("pending"));
      await refreshPool();
    } catch (e) {
      toast.error(errorText((e as Error).message));
    } finally { setBusy(false); }
  }

  const tokenLabel = mint ? shortAddress(mint.mint.toBase58(), 4, 4) : "";
  const price = pool && mint ? Number(fromBaseUnits(pool.reserveSol, 9)) / Number(fromBaseUnits(pool.reserveToken, mint.decimals)) : null;
  const initialPrice = createSolAmt && createTokAmt && mint ? Number(fromBaseUnits(createSolAmt, 9)) / Number(fromBaseUnits(createTokAmt, mint.decimals)) : null;

  return (
    <Card className="mx-auto w-full max-w-lg p-4 sm:p-5" data-testid="devnet-trade" data-network={net}>
      <div className="mb-4 flex items-start gap-3">
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", net === "devnet" ? "bg-signal/15 text-signal" : "bg-accent/15 text-accent")}>{net === "devnet" ? <FlaskConical className="size-4" /> : <Layers className="size-4" />}</span>
        <div>
          <h2 className="font-display text-lg font-semibold">{net === "devnet" ? t("title") : t("titleMainnet")}</h2>
          <p className="text-sm text-fg-muted">{net === "devnet" ? t("desc") : t("descMainnet")}</p>
        </div>
      </div>
      {net === "devnet" ? <Notice tone="signal" className="mb-4">{t("testOnly")}</Notice> : <Notice tone="warning" className="mb-4">{t("mainnetRisk")}</Notice>}

      {!mine ? <WalletButton fullWidth /> : (
        <>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void load(mintInput); }}>
            <Input value={mintInput} onChange={(e) => setMintInput(e.target.value)} placeholder={t("mintPlaceholderAny")} aria-label={t("mintLabel")} dir="ltr" className="font-mono text-xs" data-testid="devnet-mint-input" />
            <Button type="submit" variant="secondary" loading={loading} aria-label={t("find")}><Search /> <span className="hidden sm:inline">{t("find")}</span></Button>
          </form>
          {walletTokens.length > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-xs text-fg-subtle">{t("yourTokens")}</p>
              <div className="flex flex-wrap gap-1.5">
                {walletTokens.map((w) => (
                  <button key={w.mint} type="button" onClick={() => { setMintInput(w.mint); void load(w.mint); }} className={cn("rounded-lg border border-border px-2 py-1 font-mono text-[11px] hover:border-border-strong", mint?.mint.toBase58() === w.mint && "border-accent text-accent")} dir="ltr">
                    {shortAddress(w.mint, 4, 4)} · {fmt(w.amount, w.decimals, locale)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {error && <Notice tone="negative" className="mt-3">{error}</Notice>}

          {mint && pools && pool && (
            <div className="mt-5">
              <div className="mb-3 flex items-center justify-between text-xs text-fg-muted">
                <span>{t("poolFound", { token: tokenLabel })}</span>
                <button type="button" onClick={() => void refreshPool()} className="flex items-center gap-1 hover:text-fg"><RefreshCw className="size-3" /> {t("refresh")}</button>
              </div>
              <dl className="mb-3 grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-xl bg-surface-2/60 p-3"><dt className="text-xs text-fg-subtle">{t("price")}</dt><dd className="tabular">{price?.toLocaleString(locale, { maximumSignificantDigits: 6 })} SOL</dd></div>
                <div className="rounded-xl bg-surface-2/60 p-3"><dt className="text-xs text-fg-subtle">{t("liquidity")}</dt><dd className="tabular">{fmt(pool.reserveSol, 9, locale)} SOL</dd></div>
              </dl>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-xs" data-testid="lp-status">
                <span className={cn("flex items-center gap-1.5", lp && lp.burnedPct > 0 ? "text-positive" : "text-fg-muted")}>
                  <Flame className="size-3.5" />
                  {lp == null ? t("lpChecking") : lp.burnedPct > 0 ? t("lpBurned", { pct: lp.burnedPct.toLocaleString(locale, { maximumFractionDigits: 2 }) }) : t("lpNotBurned")}
                </span>
                <span className="flex items-center gap-3">
                  <Link href={`/app/scanner/token?address=${mint.mint.toBase58()}&network=${net}`} className="flex items-center gap-1 text-fg-muted hover:text-accent"><ScanSearch className="size-3.5" /> {t("scan")}</Link>
                  {lp && lp.mine > 0n && wallet.publicKey && <button type="button" onClick={() => setReview("burn")} className="flex items-center gap-1 text-negative hover:underline" data-testid="burn-lp"><Flame className="size-3.5" /> {t("burnLp")}</button>}
                </span>
              </div>

              <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-surface-2/60 p-1">
                {(["buy", "sell"] as const).map((s) => (
                  <button key={s} type="button" aria-pressed={side === s} onClick={() => { setSide(s); setAmount(""); }} className={cn("rounded-lg py-2 text-sm font-medium", side === s ? (s === "buy" ? "bg-positive/15 text-positive" : "bg-negative/15 text-negative") : "text-fg-muted hover:text-fg")} data-testid={`devnet-${s}-tab`}>
                    {t(s)}
                  </button>
                ))}
              </div>

              <div className="rounded-2xl border border-border bg-surface-2/50 p-4">
                <div className="mb-2 flex items-center justify-between text-xs text-fg-muted">
                  <span>{t("youPay")} ({side === "buy" ? "SOL" : tokenLabel})</span>
                  {inBalance != null && <span>{t("balance")}: {fmt(inBalance, inDecimals, locale)}</span>}
                </div>
                <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" aria-label={t("youPay")} className="h-auto border-0 bg-transparent p-0 text-3xl font-medium tabular shadow-none focus-visible:ring-0" data-testid="devnet-amount" />
                {mine && <AmountPresets key={side} balance={inBalance} decimals={inDecimals} isSol={side === "buy"} extraBps={side === "buy" ? reserveFeeBps(feeCfg) : 0} onPick={setAmount} testId={`devnet-${side}-presets`} />}
              </div>

              {quote && (
                <dl className="mt-4 space-y-1.5 text-sm">
                  <div className="flex justify-between"><dt className="text-fg-muted">{t("youReceive")}</dt><dd className="tabular">≈ {fmt(quote.out, side === "buy" ? mint.decimals : 9, locale)} {side === "buy" ? tokenLabel : "SOL"}</dd></div>
                  <div className="flex justify-between"><dt className="text-fg-muted">{t("minReceived")}</dt><dd className="tabular">{fmt(quote.minOut, side === "buy" ? mint.decimals : 9, locale)}</dd></div>
                  <div className="flex justify-between"><dt className="text-fg-muted">{t("poolFee")}</dt><dd className="tabular">{fmt(quote.fee, inDecimals, locale)} {side === "buy" ? "SOL" : tokenLabel}</dd></div>
                  {ozranFee > 0n && feeCfg?.fee && <div className="flex justify-between" data-testid="pool-ozran-fee"><dt className="text-fg-muted">{tTrade("ozranFee", { pct: feeCfg.fee.bps / 100 })}</dt><dd className="tabular">{fmt(ozranFee, 9, locale)} SOL</dd></div>}
                  <div className="flex justify-between"><dt className="text-fg-muted">{t("priceImpact")}</dt><dd className={cn("tabular", quote.priceImpactPct > 5 ? "text-negative" : quote.priceImpactPct > 1 ? "text-warning" : "")}>{quote.priceImpactPct < 0.01 ? "< 0.01" : quote.priceImpactPct.toFixed(2)}%</dd></div>
                  <div className="flex items-center justify-between"><dt className="text-fg-muted">{t("slippage")}</dt>
                    <dd className="flex gap-1">{[50, 100, 300].map((b) => <button key={b} type="button" aria-pressed={slippage === b} onClick={() => setSlippage(b)} className={cn("rounded-md px-2 py-0.5 text-xs", slippage === b ? "bg-accent text-accent-fg" : "bg-surface-3 text-fg-muted")}>{b / 100}%</button>)}</dd>
                  </div>
                </dl>
              )}
              {quote && quote.priceImpactPct > HIGH_IMPACT && <Notice tone="negative" className="mt-3">{t("highImpact", { pct: quote.priceImpactPct.toFixed(1) })}</Notice>}
              {insufficient && <Notice tone="warning" className="mt-3">{t("notEnough")}</Notice>}
              <div className="mt-3"><EmergencyNotice s="trading" /></div>
              {!wallet.publicKey ? <div className="mt-5"><WalletButton fullWidth /></div> : <Button variant="metal" size="lg" className="mt-5 w-full" disabled={!quote || insufficient || busy || tradingPaused} loading={busy} onClick={() => setReview("swap")} data-testid="devnet-review">
                {!amountIn ? t("enterAmount") : side === "buy" ? t("reviewBuy") : t("reviewSell")}
              </Button>}
            </div>
          )}

          {mint && pools && !pool && (
            <div className="mt-5 space-y-3" data-testid="devnet-create">
              <Notice tone="neutral" title={t("noPoolTitle")}>{t("noPool", { network: netName })}</Notice>
              {net === "mainnet" && <Notice tone="warning">{t("createRiskMainnet")}</Notice>}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-fg-muted">{t("depositSol")}
                  <Input inputMode="decimal" value={createSol} onChange={(e) => setCreateSol(e.target.value.replace(/[^\d.]/g, ""))} placeholder="1" className="mt-1" />
                  {solBal.balance != null && <span className="mt-1 block text-[11px] text-fg-subtle">{t("balance")}: {fmt(solBal.balance, 9, locale)}</span>}
                </label>
                <label className="text-xs text-fg-muted">{t("depositToken", { token: tokenLabel })}
                  <Input inputMode="decimal" value={createTok} onChange={(e) => setCreateTok(e.target.value.replace(/[^\d.]/g, ""))} placeholder="1000000" className="mt-1" />
                  {tokBal.balance != null && <span className="mt-1 block text-[11px] text-fg-subtle">{t("balance")}: {fmt(tokBal.balance, mint.decimals, locale)}</span>}
                </label>
              </div>
              {initialPrice != null && <p className="text-sm text-fg-muted">{t("initialPrice", { price: initialPrice.toLocaleString(locale, { maximumSignificantDigits: 6 }), token: tokenLabel })}</p>}
              {createFee != null && <p className="text-xs text-fg-subtle">{t("createFee", { fee: fmt(createFee, 9, locale) })}</p>}
              {createInsufficient && <Notice tone="warning">{t("notEnough")}</Notice>}
              {wallet.publicKey && <StillNeeded items={[[!createSolAmt, t("depositSol")], [!createTokAmt, t("depositToken", { token: tokenLabel })]]} />}
              {!wallet.publicKey ? <WalletButton fullWidth /> : <Button variant="metal" size="lg" className="w-full" disabled={!createSolAmt || !createTokAmt || createInsufficient || busy || tradingPaused} loading={busy} onClick={() => void reviewCreate()}>{t("reviewCreate")}</Button>}
            </div>
          )}

          {lastSig && <a href={explorerUrl("tx", lastSig, net)} target="_blank" rel="noreferrer" className="mt-3 flex items-center justify-center gap-1 text-xs text-fg-muted hover:text-accent">{t("lastTx")} <ExternalLink className="size-3" /></a>}
          <p className="mt-4 text-center text-[11px] leading-relaxed text-fg-subtle">{t("disclaimer")}</p>
        </>
      )}

      <Dialog open={review !== null} onOpenChange={(v) => !busy && !v && setReview(null)}>
        <DialogContent title={review === "burn" ? t("confirmBurnTitle") : review === "create" ? t("confirmCreateTitle") : side === "buy" ? t("confirmBuyTitle") : t("confirmSellTitle")} description={t("confirmDesc")}>
          {review === "burn" && lp && pool && (
            <div className="space-y-3 text-sm">
              <Notice tone="negative">{t("burnLpDesc")}</Notice>
              <div className="flex justify-between"><span className="text-fg-muted">{t("yourLp")}</span><span className="tabular">{fmt(lp.mine, pool.pool.lpDecimals, locale)} LP</span></div>
              <div className="flex justify-between"><span className="text-fg-muted">{t("network")}</span><span>{netName}</span></div>
              <label className="flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5" checked={burnAck} onChange={(e) => setBurnAck(e.target.checked)} data-testid="burn-ack" /> {t("burnAck")}</label>
            </div>
          )}
          {review === "swap" && quote && mint && (
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-fg-muted">{t("youPay")}</dt><dd className="tabular">{fmt(quote.amountIn, inDecimals, locale)} {side === "buy" ? "SOL" : tokenLabel}</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("youReceive")}</dt><dd className="tabular">≈ {fmt(quote.out, side === "buy" ? mint.decimals : 9, locale)} {side === "buy" ? tokenLabel : "SOL"}</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("minReceived")}</dt><dd className="tabular">{fmt(quote.minOut, side === "buy" ? mint.decimals : 9, locale)}</dd></div>
              {ozranFee > 0n && feeCfg?.fee && <div className="flex justify-between" data-testid="pool-ozran-fee-review"><dt className="text-fg-muted">{tTrade("ozranFee", { pct: feeCfg.fee.bps / 100 })}</dt><dd className="tabular">{fmt(ozranFee, 9, locale)} SOL</dd></div>}
              <div className="flex justify-between"><dt className="text-fg-muted">{t("network")}</dt><dd>{netName}</dd></div>
              {ozranFee > 0n && <FeeNote />}
            </dl>
          )}
          {review === "create" && createSolAmt && createTokAmt && (
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-fg-muted">{t("depositSol")}</dt><dd className="tabular">{fmt(createSolAmt, 9, locale)} SOL</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("depositToken", { token: tokenLabel })}</dt><dd className="tabular">{fmt(createTokAmt, mint!.decimals, locale)}</dd></div>
              {createFee != null && <div className="flex justify-between"><dt className="text-fg-muted">{t("createFeeLabel")}</dt><dd className="tabular">{fmt(createFee, 9, locale)} SOL</dd></div>}
              <div className="flex justify-between"><dt className="text-fg-muted">{t("poolNetworkCost")}</dt><dd className="tabular">≈ {fmt(poolNetworkCost(net), 9, locale)} SOL</dd></div>
              {createFee != null && <div className="flex justify-between font-medium" data-testid="pool-total"><dt>{t("poolTotal")}</dt><dd className="tabular">≈ {fmt(createSolAmt + createFee + poolNetworkCost(net), 9, locale)} SOL</dd></div>}
              <div className="flex justify-between"><dt className="text-fg-muted">{t("network")}</dt><dd>{netName}</dd></div>
            </dl>
          )}
          {review === "swap" && quote && quote.priceImpactPct > HIGH_IMPACT && <label className="mt-3 flex items-start gap-2 text-sm text-negative"><input type="checkbox" checked={impactOk} onChange={(e) => setImpactFor(e.target.checked ? quote : null)} className="mt-0.5" data-testid="pool-impact-yes" />{tTrade("impactAck", { pct: quote.priceImpactPct.toFixed(2) })}</label>}
          <p className="mt-3 text-xs text-fg-subtle">{t("walletWillAsk")}</p>
          <SigningNotes network={net} history={review === "swap"} className="mt-3" />
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => setReview(null)}>{t("cancel")}</Button>
            <Button variant={review === "burn" ? "danger" : "metal"} className="flex-1" loading={busy} disabled={(review === "burn" && !burnAck) || (review === "swap" && !impactOk)} onClick={() => void (review === "burn" ? executeBurn() : review === "create" ? executeCreate() : executeSwap())} data-testid="devnet-confirm">{t("confirm")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
