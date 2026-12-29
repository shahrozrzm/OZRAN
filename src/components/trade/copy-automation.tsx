"use client";
/**
 * Automated copy-trading buys (option 5a): the user's own Swig smart wallet, with a limited role for OZRAN's executor.
 * Every step that touches funds or permissions (create, deposit, grant, withdraw, revoke) is a transaction the user
 * signs in their own wallet. The executor can only buy, within the daily cap the chain enforces; it cannot sell,
 * withdraw, move tokens, or change roles. The user can withdraw or revoke at any time.
 */
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useTxText } from "@/components/shell/use-tx-text";
import { botError } from "@/lib/notification-text";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Swig, findSwigPda } from "@swig-wallet/classic";
import { toast } from "sonner";
import { Bot, ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/input";
import { ErrorState, Notice } from "@/components/ui/misc";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { api } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-fetch";
import { sendWithWallet, confirmOrThrow } from "@/lib/client/send-tx";
import { TX_UNCONFIRMED } from "@/lib/client/tx-errors";
import { explorerUrl } from "@/lib/solana/constants";
import { parseAmount } from "@/lib/solana/token-builder";
import { fromBaseUnits, shortAddress } from "@/lib/utils";
import {
  automationSwigId, buildCreateWallet, buildDeposit, buildGrantExecutor, buildRevokeExecutor, buildWithdrawSol, buildWithdrawToken,
  DEFAULT_DAILY_CAP_LAMPORTS, DEFAULT_MAX_TRADE_LAMPORTS, executorRole, validatePolicy, walletAddress,
} from "@/lib/swig/automation";
import { AUTOMATION_DAYS, DEFAULT_AUTOMATION_DAYS } from "@/lib/swig/plan";

type Exec = { id: string; leader: string; signalSignature: string; mint: string; lamports: string; status: "PENDING" | "SKIPPED" | "SENT" | "CONFIRMED" | "FAILED"; reason: string | null; signature: string | null; createdAt: string };
type Auto = { swigAddress: string; walletAddress: string; dailyCapLamports: string; maxTradeLamports: string; enabled: boolean; lastRunAt: string | null; lastError: string | null; expiresAt: string | null };
type Resp = { status: { available: boolean; executor: string | null; mainnetAllowed: boolean }; automation: Auto | null; executions: Exec[] };
type Holding = { mint: string; amount: bigint; decimals: number };

const sol = (v: string | bigint, locale: string) => Number(fromBaseUnits(v, 9)).toLocaleString(locale, { maximumFractionDigits: 4 });
const STATUS_TONE: Record<Exec["status"], "positive" | "negative" | "neutral" | "warning"> = { CONFIRMED: "positive", SENT: "warning", PENDING: "neutral", SKIPPED: "neutral", FAILED: "negative" };

export function CopyAutomation({ network }: { network: "devnet" | "mainnet" }) {
  const t = useTranslations("copyTrade.auto");
  const txText = useTxText();
  const tr = useTranslations();
  const tsk = useTranslations("copyTrade.bot.skip");
  const locale = useLocale();
  const wallet = useWallet();
  const { connection } = useConnection();
  const res = useApi<Resp>(`/api/copy-trade/automation?network=${network}`, { refreshMs: 30_000 });
  const [swig, setSwig] = useState<Swig | null | undefined>(undefined);
  const [swigAddress, setSwigAddress] = useState<PublicKey | null>(null);
  const [balance, setBalance] = useState<bigint>(0n);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [cap, setCap] = useState(fromBaseUnits(DEFAULT_DAILY_CAP_LAMPORTS, 9));
  const [perTrade, setPerTrade] = useState(fromBaseUnits(DEFAULT_MAX_TRADE_LAMPORTS, 9));
  const [days, setDays] = useState<number>(DEFAULT_AUTOMATION_DAYS);
  const [amount, setAmount] = useState("0.1");
  // Whose bot is shown. Changing it on chain needs that wallet connected here (`locked`); pausing it does not.
  const { key: owner, canSign } = useMyWallet();
  const executor = res.data?.status.executor ? new PublicKey(res.data.status.executor) : null;

  const [unread, setUnread] = useState(false); // the chain did not answer: that is not "you have no bot"
  const reload = useCallback(async () => {
    const addr = owner ? findSwigPda(await automationSwigId(owner)) : null;
    if (!addr) { setSwig(undefined); return; }
    setSwigAddress(addr);
    const info = await connection.getAccountInfo(addr, "confirmed");
    setUnread(false);
    if (!info) { setSwig(null); setBalance(0n); setHoldings([]); return; }
    const s = Swig.fromRawAccountData(addr, Uint8Array.from(info.data));
    setSwig(s);
    const w = await walletAddress(s);
    setBalance(BigInt(await connection.getBalance(w, "confirmed")));
    const toks = await connection.getParsedTokenAccountsByOwner(w, { programId: TOKEN_PROGRAM_ID }, "confirmed");
    setHoldings(toks.value.flatMap((a) => {
      const i = a.account.data.parsed.info as { mint: string; tokenAmount: { amount: string; decimals: number } };
      const n = BigInt(i.tokenAmount.amount);
      return n > 0n ? [{ mint: i.mint, amount: n, decimals: i.tokenAmount.decimals }] : [];
    }));
  }, [owner, connection]);

  useEffect(() => {
    let live = true;
    // What is shown belongs to one wallet: if the read for the next one fails, the one before must not stay.
    const id = setTimeout(() => { setSwig(undefined); setUnread(false); reload().catch(() => { if (live) setUnread(true); }); }, 0);
    return () => { live = false; clearTimeout(id); };
  }, [reload, network]);

  const run = async (label: string, build: () => Promise<TransactionInstruction[]>, after?: () => Promise<unknown>) => {
    setBusy(label);
    try {
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, await build());
      await confirmOrThrow(connection, signature, lastValidBlockHeight);
      if (after) await after();
      toast.success(t("done"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", signature, network), "_blank", "noopener") } });
    } catch (e) {
      const m = (e as Error).message;
      if (m === TX_UNCONFIRMED) setAmount(""); // it may still arrive: one more tap must not deposit twice (BUG-105)
      toast.error(m === "INSUFFICIENT_FUNDS" ? t("noFunds") : txText(m));
    } finally {
      setBusy(null);
      await reload().catch(() => {});
      res.refresh();
    }
  };

  // Turning on again after a pause keeps the limit per trade that was set; the field for it is not on screen then (BUG-103).
  const enable = (maxTradeLamports = (parseAmount(perTrade, 9) ?? 0n).toString()) => api("/api/copy-trade/automation", { method: "POST", json: { network, swigAddress: swigAddress!.toBase58(), ownerWallet: owner!.toBase58(), maxTradeLamports, days } });
  const disable = () => api(`/api/copy-trade/automation?network=${network}`, { method: "DELETE" });
  const lamportsOf = (v: string) => parseAmount(v, 9) ?? 0n;

  const daysPicker = (
    <Field label={t("runFor")} className="w-36">
      <Select value={days} onChange={(e) => setDays(Number(e.target.value))} data-testid="automation-days">
        {AUTOMATION_DAYS.map((d) => <option key={d} value={d}>{t("days", { count: d })}</option>)}
      </Select>
    </Field>
  );
  const st = res.data?.status;
  const locked = !!busy || !canSign;
  const auto = res.data?.automation;
  const hasRole = !!(swig && executor && executorRole(swig, executor) != null);
  const capL = lamportsOf(cap), perL = lamportsOf(perTrade);
  const policyErr = validatePolicy({ dailyCapLamports: capL }) ?? (perL <= 0n || perL > capL ? "perTrade" : null);

  return (
    <Card className="mb-6 p-4" data-testid="copy-automation">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Bot className="size-4 text-accent" /> {t("title")}</h2>
        {auto?.enabled && hasRole ? <Badge tone="positive">{t("running")}</Badge> : <Badge>{t("off")}</Badge>}
      </div>
      <Notice tone="signal" icon={<ShieldCheck className="size-4" />} className="mb-3">{t("explain")}</Notice>

      {res.error ? <ErrorState message={res.error.message} onRetry={res.refresh} /> : !res.data ? <Loader2 className="size-4 animate-spin" /> : !st?.available ? (
        <Notice tone="warning">{network === "mainnet" ? t("mainnetOff") : t("unavailable")}</Notice>
      ) : !owner || (swig === null && !canSign) ? <WalletButton /> : swig === undefined && unread ? <ErrorState message={tr("common.unavailable")} onRetry={() => void reload().catch(() => {})} /> : swig === undefined ? <Loader2 className="size-4 animate-spin" /> : swig === null ? (
        <Button disabled={!!busy} onClick={() => run("create", async () => (await buildCreateWallet(owner, await automationSwigId(owner))).ixs)}>
          {busy === "create" && <Loader2 className="animate-spin" />} {t("create")}
        </Button>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-fg-muted">{t("wallet")}</dt>
            <dd className="text-end"><a className="inline-flex items-center gap-1 hover:text-accent" href={explorerUrl("address", auto?.walletAddress ?? swigAddress!.toBase58(), network)} target="_blank" rel="noopener noreferrer">{shortAddress(auto?.walletAddress ?? swigAddress!.toBase58())} <ExternalLink className="size-3" /></a></dd>
            <dt className="text-fg-muted">{t("balance")}</dt><dd className="tabular text-end">{sol(balance, locale)} SOL</dd>
            {auto && <><dt className="text-fg-muted">{t("cap")}</dt><dd className="tabular text-end">{sol(auto.dailyCapLamports, locale)} SOL</dd>
              <dt className="text-fg-muted">{t("perTrade")}</dt><dd className="tabular text-end">{sol(auto.maxTradeLamports, locale)} SOL</dd>
              <dt className="text-fg-muted">{t("lastRun")}</dt><dd className="text-end">{auto.lastRunAt ? new Date(auto.lastRunAt).toLocaleString(locale) : "—"}</dd>
              {auto.enabled && auto.expiresAt && <><dt className="text-fg-muted">{t("until")}</dt><dd className="text-end">{new Date(auto.expiresAt).toLocaleString(locale)}</dd></>}</>}
          </dl>
          {auto?.lastError && <Notice tone="negative">{botError(tr, auto.lastError)}</Notice>}

          {!canSign && <WalletButton />}
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t("amount")} className="w-32"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Button variant="secondary" disabled={locked || lamportsOf(amount) <= 0n} onClick={() => run("deposit", () => buildDeposit(swig, owner, lamportsOf(amount)))}>{busy === "deposit" && <Loader2 className="animate-spin" />} {t("deposit")}</Button>
            <Button variant="secondary" disabled={locked || lamportsOf(amount) <= 0n || lamportsOf(amount) > balance} onClick={() => run("withdraw", () => buildWithdrawSol(swig, owner, lamportsOf(amount)))}>{busy === "withdraw" && <Loader2 className="animate-spin" />} {t("withdraw")}</Button>
          </div>

          {!hasRole ? (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <Field label={t("capLabel")} className="w-36"><Input inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} /></Field>
                <Field label={t("perTradeLabel")} className="w-36"><Input inputMode="decimal" value={perTrade} onChange={(e) => setPerTrade(e.target.value)} /></Field>
                {daysPicker}
              </div>
              {policyErr && <p className="text-xs text-negative">{t(`err.${policyErr}`)}</p>}
              <Button disabled={locked || !!policyErr} onClick={() => run("grant", () => buildGrantExecutor(swig, owner, executor!, { dailyCapLamports: capL }, network), () => enable())}>
                {busy === "grant" && <Loader2 className="animate-spin" />} {t("grant")}
              </Button>
              <p className="text-xs text-fg-muted">{t("grantNote", { executor: shortAddress(executor!.toBase58()) })}</p>
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              {!auto?.enabled && daysPicker}
              {auto?.enabled
                ? <Button variant="secondary" disabled={!!busy} onClick={async () => { setBusy("pause"); await disable().catch((e: Error) => toast.error(e.message)); setBusy(null); res.refresh(); }}>{t("pause")}</Button>
                : <Button disabled={!!busy} onClick={async () => { setBusy("on"); await enable(auto?.maxTradeLamports).then(() => toast.success(t("done"))).catch((e: Error) => toast.error(e.message)); setBusy(null); res.refresh(); }}>{t("turnOn")}</Button>}
              <Button variant="danger" disabled={locked} onClick={() => run("revoke", () => buildRevokeExecutor(swig, owner, executor!), disable)}>{busy === "revoke" && <Loader2 className="animate-spin" />} {t("revoke")}</Button>
            </div>
          )}

          {holdings.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-medium">{t("holdings")}</h3>
              <ul className="space-y-1 text-sm">
                {holdings.map((h) => (
                  <li key={h.mint} className="flex items-center justify-between gap-2">
                    <span className="tabular">{Number(fromBaseUnits(h.amount, h.decimals)).toLocaleString(locale, { maximumFractionDigits: 4 })} · {shortAddress(h.mint)}</span>
                    <Button size="sm" variant="secondary" disabled={locked} onClick={() => run(`tok-${h.mint}`, () => buildWithdrawToken(swig, owner, new PublicKey(h.mint), h.amount))}>{t("moveToWallet")}</Button>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-fg-muted">{t("sellNote")}</p>
            </div>
          )}

          {!!res.data.executions.length && (
            <div>
              <h3 className="mb-1 text-sm font-medium">{t("history")}</h3>
              <ul className="space-y-1 text-xs">
                {res.data.executions.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2">
                    <Badge tone={STATUS_TONE[x.status]}>{t(`status.${x.status}`)}</Badge>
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
