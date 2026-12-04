"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { toast } from "sonner";
import { ExternalLink, FlaskConical, RefreshCw, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/misc";
import { WalletButton } from "@/components/shell/wallet-button";
import { sendWithWallet, waitForConfirmation } from "@/lib/client/send-tx";
import { buildCreatePoolIxs, buildSwapIxs, cpmmConfigAddress, cpmmPoolAddress, decodeConfig, findSolPools, quoteExactIn, sortMints, type PoolState } from "@/lib/solana/cpmm";
import { parseAmount } from "@/lib/solana/token-builder";
import { explorerUrl, NATIVE_MINT } from "@/lib/solana/constants";
import { fromBaseUnits, shortAddress, cn } from "@/lib/utils";
import { useTokenBalance } from "./use-balance";

type Side = "buy" | "sell";
type MintInfo = { mint: PublicKey; program: PublicKey; decimals: number };
type WalletToken = { mint: string; amount: bigint; decimals: number };
const FEE_RESERVE = 10_000_000n; // keep 0.01 SOL for network fees and rent

const fmt = (v: bigint, decimals: number, locale: string) => {
  const n = Number(fromBaseUnits(v, decimals));
  return n.toLocaleString(locale, { maximumFractionDigits: n >= 1 ? Math.min(6, decimals) : Math.min(decimals, 9) });
};

/**
 * Devnet trading against Raydium CPMM pools: find a SOL pool for a token, buy or sell, or create the
 * pool when none exists. Test tokens only. Every transaction is simulated, reviewed and signed by the user.
 */
export function DevnetTrade() {
  const t = useTranslations("devnetTrade");
  const locale = useLocale();
  const wallet = useWallet();
  const { connection } = useConnection();
  const [mintInput, setMintInput] = useState("");
  const [mint, setMint] = useState<MintInfo | null>(null);
  const [pools, setPools] = useState<PoolState[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [walletTokens, setWalletTokens] = useState<WalletToken[]>([]);
  const [side, setSide] = useState<Side>("buy");
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(100);
  const [review, setReview] = useState<"swap" | "create" | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastSig, setLastSig] = useState<string | null>(null);
  const [createSol, setCreateSol] = useState("");
  const [createTok, setCreateTok] = useState("");
  const [createFee, setCreateFee] = useState<bigint | null>(null);

  const solBal = useTokenBalance(wallet.publicKey ? NATIVE_MINT : null);
  const tokBal = useTokenBalance(mint && wallet.publicKey ? mint.mint.toBase58() : null);
  const pool = pools?.[0] ?? null;

  const loadWalletTokens = useCallback(async () => {
    if (!wallet.publicKey) return setWalletTokens([]);
    try {
      const lists = await Promise.all([TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map((programId) => connection.getParsedTokenAccountsByOwner(wallet.publicKey!, { programId }, "confirmed")));
      const out: WalletToken[] = [];
      for (const a of lists.flatMap((l) => l.value)) {
        const info = (a.account.data.parsed as { info: { mint: string; tokenAmount: { amount: string; decimals: number } } }).info;
        if (info.mint === NATIVE_MINT || info.tokenAmount.amount === "0") continue;
        out.push({ mint: info.mint, amount: BigInt(info.tokenAmount.amount), decimals: info.tokenAmount.decimals });
      }
      setWalletTokens(out.slice(0, 12));
    } catch { setWalletTokens([]); }
  }, [connection, wallet.publicKey]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- token list is read from the RPC (external system)
  useEffect(() => { void loadWalletTokens(); }, [loadWalletTokens]);

  const load = useCallback(async (value: string) => {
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
      if (!info || (!info.owner.equals(TOKEN_PROGRAM_ID) && !info.owner.equals(TOKEN_2022_PROGRAM_ID)) || info.data.length < 82) { setError(t("notAMint")); return; }
      setMint({ mint: key, program: info.owner, decimals: info.data[44] });
      setPools(await findSolPools(connection, key));
    } catch (e) {
      setError(t("loadFailed", { reason: (e as Error).message.slice(0, 120) }));
    } finally { setLoading(false); }
  }, [connection, t]);

  const refreshPool = useCallback(async () => {
    if (mint) setPools(await findSolPools(connection, mint.mint));
    void solBal.refresh();
    void tokBal.refresh();
  }, [connection, mint, solBal, tokBal]);

  // Pool creation fee comes from the on-chain AMM config, not a hardcoded value.
  useEffect(() => {
    if (!mint || (pools && pools.length)) return;
    let live = true;
    void connection.getAccountInfo(cpmmConfigAddress(0), "confirmed").then((i) => { if (live && i) setCreateFee(decodeConfig(cpmmConfigAddress(0), i.data).createPoolFee); });
    return () => { live = false; };
  }, [connection, mint, pools]);

  const inDecimals = side === "buy" ? 9 : mint?.decimals ?? 0;
  const amountIn = useMemo(() => (amount ? parseAmount(amount, inDecimals) : null), [amount, inDecimals]);
  const quote = useMemo(() => (pool && amountIn ? quoteExactIn(pool, side, amountIn, slippage) : null), [pool, amountIn, side, slippage]);
  const inBalance = side === "buy" ? solBal.balance : tokBal.balance;
  const insufficient = amountIn != null && inBalance != null && amountIn > (side === "buy" ? (inBalance > FEE_RESERVE ? inBalance - FEE_RESERVE : 0n) : inBalance);

  const createSolAmt = createSol ? parseAmount(createSol, 9) : null;
  const createTokAmt = mint && createTok ? parseAmount(createTok, mint.decimals) : null;
  const createInsufficient =
    (createSolAmt != null && solBal.balance != null && createSolAmt + (createFee ?? 0n) + FEE_RESERVE * 3n > solBal.balance) ||
    (createTokAmt != null && tokBal.balance != null && createTokAmt > tokBal.balance);

  function errorText(m: string) {
    if (/reject/i.test(m)) return t("rejected");
    if (m === "INSUFFICIENT_FUNDS") return t("insufficientFunds");
    if (m === "TX_FAILED") return t("txFailed");
    if (m === "TX_EXPIRED") return t("txExpired");
    return m.length > 240 ? `${m.slice(0, 240)}…` : m;
  }

  async function executeSwap() {
    if (!wallet.publicKey || !pool || !quote) return;
    setBusy(true);
    try {
      // Re-read the pool right before signing so the minimum output reflects current reserves.
      const fresh = (await findSolPools(connection, pool.pool.mint0.toBase58() === NATIVE_MINT ? pool.pool.mint1 : pool.pool.mint0)).find((p) => p.pool.address.equals(pool.pool.address)) ?? pool;
      const q = quoteExactIn(fresh, side, quote.amountIn, slippage);
      if (!q) throw new Error(t("noQuote"));
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, buildSwapIxs({ owner: wallet.publicKey, state: fresh, side, amountIn: q.amountIn, minOut: q.minOut }));
      setReview(null);
      toast.info(t("submitted"));
      const ok = await waitForConfirmation(connection, signature, lastValidBlockHeight);
      setLastSig(signature);
      if (ok) toast.success(side === "buy" ? t("bought") : t("sold"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", signature, "devnet"), "_blank") } });
      else toast.warning(t("pending"));
      setAmount("");
      await refreshPool();
    } catch (e) {
      toast.error(errorText((e as Error).message));
    } finally { setBusy(false); }
  }

  async function executeCreate() {
    if (!wallet.publicKey || !mint || !createSolAmt || !createTokAmt) return;
    setBusy(true);
    try {
      // First AMM config whose pool for this pair does not exist yet and that allows pool creation.
      const [m0, m1] = sortMints(mint.mint, new PublicKey(NATIVE_MINT));
      let config = null;
      for (let i = 0; i < 4 && !config; i++) {
        const addr = cpmmConfigAddress(i);
        const [cfgInfo, poolInfo] = await connection.getMultipleAccountsInfo([addr, cpmmPoolAddress(addr, m0, m1)], "confirmed");
        if (cfgInfo && !poolInfo) {
          const c = decodeConfig(addr, cfgInfo.data);
          if (!c.disableCreatePool) config = c;
        }
      }
      if (!config) throw new Error(t("noConfig"));
      const { ixs } = buildCreatePoolIxs({ owner: wallet.publicKey, config, tokenMint: mint.mint, tokenProgram: mint.program, solAmount: createSolAmt, tokenAmount: createTokAmt });
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, ixs);
      setReview(null);
      toast.info(t("submitted"));
      const ok = await waitForConfirmation(connection, signature, lastValidBlockHeight);
      setLastSig(signature);
      if (ok) toast.success(t("poolCreated"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", signature, "devnet"), "_blank") } });
      else toast.warning(t("pending"));
      setCreateSol("");
      setCreateTok("");
      await refreshPool();
    } catch (e) {
      toast.error(errorText((e as Error).message));
    } finally { setBusy(false); }
  }

  const tokenLabel = mint ? shortAddress(mint.mint.toBase58(), 4, 4) : "";
  const price = pool && mint ? Number(fromBaseUnits(pool.reserveSol, 9)) / Number(fromBaseUnits(pool.reserveToken, mint.decimals)) : null;
  const initialPrice = createSolAmt && createTokAmt && mint ? Number(fromBaseUnits(createSolAmt, 9)) / Number(fromBaseUnits(createTokAmt, mint.decimals)) : null;

  return (
    <Card className="mx-auto w-full max-w-lg p-4 sm:p-5" data-testid="devnet-trade">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-signal/15 text-signal"><FlaskConical className="size-4" /></span>
        <div>
          <h2 className="font-display text-lg font-semibold">{t("title")}</h2>
          <p className="text-sm text-fg-muted">{t("desc")}</p>
        </div>
      </div>
      <Notice tone="signal" className="mb-4">{t("testOnly")}</Notice>

      {!wallet.publicKey ? <WalletButton fullWidth /> : (
        <>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void load(mintInput); }}>
            <Input value={mintInput} onChange={(e) => setMintInput(e.target.value)} placeholder={t("mintPlaceholder")} aria-label={t("mintLabel")} dir="ltr" className="font-mono text-xs" data-testid="devnet-mint-input" />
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
              <dl className="mb-4 grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-xl bg-surface-2/60 p-3"><dt className="text-xs text-fg-subtle">{t("price")}</dt><dd className="tabular">{price?.toLocaleString(locale, { maximumSignificantDigits: 6 })} SOL</dd></div>
                <div className="rounded-xl bg-surface-2/60 p-3"><dt className="text-xs text-fg-subtle">{t("liquidity")}</dt><dd className="tabular">{fmt(pool.reserveSol, 9, locale)} SOL</dd></div>
              </dl>

              <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-surface-2/60 p-1">
                {(["buy", "sell"] as const).map((s) => (
                  <button key={s} type="button" onClick={() => { setSide(s); setAmount(""); }} className={cn("rounded-lg py-2 text-sm font-medium", side === s ? (s === "buy" ? "bg-positive/15 text-positive" : "bg-negative/15 text-negative") : "text-fg-muted hover:text-fg")} data-testid={`devnet-${s}-tab`}>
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
              </div>

              {quote && (
                <dl className="mt-4 space-y-1.5 text-sm">
                  <div className="flex justify-between"><dt className="text-fg-muted">{t("youReceive")}</dt><dd className="tabular">≈ {fmt(quote.out, side === "buy" ? mint.decimals : 9, locale)} {side === "buy" ? tokenLabel : "SOL"}</dd></div>
                  <div className="flex justify-between"><dt className="text-fg-muted">{t("minReceived")}</dt><dd className="tabular">{fmt(quote.minOut, side === "buy" ? mint.decimals : 9, locale)}</dd></div>
                  <div className="flex justify-between"><dt className="text-fg-muted">{t("poolFee")}</dt><dd className="tabular">{fmt(quote.fee, inDecimals, locale)} {side === "buy" ? "SOL" : tokenLabel}</dd></div>
                  <div className="flex justify-between"><dt className="text-fg-muted">{t("priceImpact")}</dt><dd className={cn("tabular", quote.priceImpactPct > 5 ? "text-negative" : quote.priceImpactPct > 1 ? "text-warning" : "")}>{quote.priceImpactPct < 0.01 ? "< 0.01" : quote.priceImpactPct.toFixed(2)}%</dd></div>
                  <div className="flex items-center justify-between"><dt className="text-fg-muted">{t("slippage")}</dt>
                    <dd className="flex gap-1">{[50, 100, 300].map((b) => <button key={b} type="button" onClick={() => setSlippage(b)} className={cn("rounded-md px-2 py-0.5 text-xs", slippage === b ? "bg-accent text-accent-fg" : "bg-surface-3 text-fg-muted")}>{b / 100}%</button>)}</dd>
                  </div>
                </dl>
              )}
              {insufficient && <Notice tone="warning" className="mt-3">{t("notEnough")}</Notice>}
              <Button variant="metal" size="lg" className="mt-5 w-full" disabled={!quote || insufficient || busy} loading={busy} onClick={() => setReview("swap")} data-testid="devnet-review">
                {!amountIn ? t("enterAmount") : side === "buy" ? t("reviewBuy") : t("reviewSell")}
              </Button>
            </div>
          )}

          {mint && pools && !pool && (
            <div className="mt-5 space-y-3" data-testid="devnet-create">
              <Notice tone="neutral" title={t("noPoolTitle")}>{t("noPool")}</Notice>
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
              <Button variant="metal" size="lg" className="w-full" disabled={!createSolAmt || !createTokAmt || createInsufficient || busy} loading={busy} onClick={() => setReview("create")}>{t("reviewCreate")}</Button>
            </div>
          )}

          {lastSig && <a href={explorerUrl("tx", lastSig, "devnet")} target="_blank" rel="noreferrer" className="mt-3 flex items-center justify-center gap-1 text-xs text-fg-muted hover:text-accent">{t("lastTx")} <ExternalLink className="size-3" /></a>}
          <p className="mt-4 text-center text-[11px] leading-relaxed text-fg-subtle">{t("disclaimer")}</p>
        </>
      )}

      <Dialog open={review !== null} onOpenChange={(v) => !busy && !v && setReview(null)}>
        <DialogContent title={review === "create" ? t("confirmCreateTitle") : side === "buy" ? t("confirmBuyTitle") : t("confirmSellTitle")} description={t("confirmDesc")}>
          {review === "swap" && quote && mint && (
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-fg-muted">{t("youPay")}</dt><dd className="tabular">{fmt(quote.amountIn, inDecimals, locale)} {side === "buy" ? "SOL" : tokenLabel}</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("youReceive")}</dt><dd className="tabular">≈ {fmt(quote.out, side === "buy" ? mint.decimals : 9, locale)} {side === "buy" ? tokenLabel : "SOL"}</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("minReceived")}</dt><dd className="tabular">{fmt(quote.minOut, side === "buy" ? mint.decimals : 9, locale)}</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("network")}</dt><dd>Solana Devnet</dd></div>
            </dl>
          )}
          {review === "create" && createSolAmt && createTokAmt && (
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-fg-muted">{t("depositSol")}</dt><dd className="tabular">{fmt(createSolAmt, 9, locale)} SOL</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("depositToken", { token: tokenLabel })}</dt><dd className="tabular">{fmt(createTokAmt, mint!.decimals, locale)}</dd></div>
              {createFee != null && <div className="flex justify-between"><dt className="text-fg-muted">{t("createFeeLabel")}</dt><dd className="tabular">{fmt(createFee, 9, locale)} SOL</dd></div>}
              <div className="flex justify-between"><dt className="text-fg-muted">{t("network")}</dt><dd>Solana Devnet</dd></div>
            </dl>
          )}
          <p className="mt-3 text-xs text-fg-subtle">{t("walletWillAsk")}</p>
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => setReview(null)}>{t("cancel")}</Button>
            <Button variant="metal" className="flex-1" loading={busy} onClick={() => void (review === "create" ? executeCreate() : executeSwap())} data-testid="devnet-confirm">{t("confirm")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
