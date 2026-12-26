"use client";
import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { toast } from "sonner";
import { Lock, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/input";
import { Address, ErrorState, Notice, Progress, Skeleton } from "@/components/ui/misc";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { useNetwork } from "@/components/providers/network-provider";
import { useTokenBalance } from "@/components/trade/use-balance";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { sendWithWallet, confirmOrThrow } from "@/lib/client/send-tx";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { notRateLimited, readWithRetry } from "@/lib/client/read-retry";
import { formatNumber, fromBaseUnits, toBaseUnits } from "@/lib/utils";
import { LOCK_CATEGORIES, MAX_TRANCHES, buildClaimLock, buildCreateLock, validateLockArgs, vestedAt, type CreateLockArgs, type LockCategory } from "@/lib/launchpad/curve";
import { txErrorKey, useNowSec, type LockView } from "./shared";

/** Mint decimals and token program (classic SPL or Token-2022), read from the chain. */
function useMintMeta(mint: string | null) {
  const { connection } = useConnection();
  const [m, setM] = useState<{ decimals: number; program: PublicKey } | null>(null);
  useEffect(() => {
    if (!mint || !isValidSolanaAddress(mint)) return;
    let live = true;
    void readWithRetry(() => connection.getParsedAccountInfo(new PublicKey(mint)), { stopped: () => !live, retryable: notRateLimited }).then((x) => {
      if (!x.ok) return;
      const r = x.value;
      const dec = (r.value?.data as { parsed?: { info?: { decimals?: number } } } | undefined)?.parsed?.info?.decimals;
      if (live && r.value && dec != null) setM({ decimals: dec, program: r.value.owner });
    });
    return () => { live = false; };
  }, [connection, mint]);
  return mint && isValidSolanaAddress(mint) ? m : null;
}

export function LockManager() {
  const t = useTranslations("curves.lockPage");
  const params = useSearchParams();
  const { network } = useNetwork();
  const [mint, setMint] = useState(params.get("mint") ?? "");
  const me = useMyWallet().address;
  const query = isValidSolanaAddress(mint) ? `mint=${mint}` : me ? `wallet=${me}` : null;
  const list = useApi<{ items: LockView[] }>(query ? `/api/launchpad/locks?network=${network}&${query}` : null, { refreshMs: 30_000 });
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_420px]" data-testid="lock-manager">
      <div className="grid content-start gap-5">
        <Notice tone="signal" icon={<ShieldCheck className="size-4" />}>{t("intro")}</Notice>
        <Field label={t("lookup")} htmlFor="lk-find"><Input id="lk-find" dir="ltr" value={mint} onChange={(e) => setMint(e.target.value.trim())} placeholder={t("lookupPh")} /></Field>
        {!query ? <Notice>{t("connectOrMint")}</Notice> : list.error ? <ErrorState message={list.error.message} onRetry={list.refresh} /> : list.loading && !list.data ? <Skeleton className="h-40" /> : !list.data?.items.length ? <p className="text-sm text-fg-muted">{t("none")}</p> : (
          <div className="grid gap-3">{list.data.items.map((l) => <LockRow key={l.address} l={l} me={me} onChanged={list.refresh} />)}</div>
        )}
      </div>
      <CreateLock defaultMint={isValidSolanaAddress(mint) ? mint : ""} onCreated={list.refresh} />
    </div>
  );
}

function LockRow({ l, me, onChanged }: { l: LockView; me: string | null; onChanged: () => void }) {
  const t = useTranslations("curves.lockPage");
  const tl = useTranslations("curves.locks");
  const te = useTranslations("curves.errors");
  const locale = useLocale();
  const { network } = useNetwork();
  const { connection } = useConnection();
  const wallet = useWallet();
  const meta = useMintMeta(l.mint);
  const now = useNowSec(5000);
  const [busy, setBusy] = useState(false);
  const total = BigInt(l.total), claimed = BigInt(l.claimed);
  const vested = vestedAt({ total, startTs: Date.parse(l.startAt) / 1000, cliffTs: Date.parse(l.cliffAt) / 1000, endTs: Date.parse(l.endAt) / 1000, tranches: l.tranches.map((x) => ({ ts: x.ts, amount: BigInt(x.amount) })) }, now);
  const claimable = vested > claimed ? vested - claimed : 0n;
  const dec = meta?.decimals ?? 0;
  async function claim() {
    if (!wallet.publicKey || !meta) return;
    setBusy(true);
    try {
      const ixs = buildClaimLock({ beneficiary: wallet.publicKey, lock: { address: new PublicKey(l.address), mint: new PublicKey(l.mint) }, tokenProgram: meta.program });
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, ixs);
      await confirmOrThrow(connection, signature, lastValidBlockHeight);
      await api(`/api/launchpad/locks?network=${network}&address=${l.address}`).catch(() => {});
      toast.success(t("claimed"));
      onChanged();
    } catch (e) { toast.error(te(txErrorKey(e instanceof Error ? e.message : String(e)))); } finally { setBusy(false); }
  }
  return (
    <Card data-testid="lock-row">
      <CardContent className="grid gap-2 p-4 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="positive"><ShieldCheck />{tl("verified")}</Badge>
          <span className="font-medium">{tl(`category.${l.category}`)}</span>
          <Address value={l.address} />
          <span className="ms-auto text-fg-subtle">{t("mintLabel")} <Address value={l.mint} /></span>
        </div>
        <Progress value={total > 0n ? Number((vested * 10_000n) / total) / 100 : 0} />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <span>{tl("amount")}: <b className="tabular" dir="ltr">{meta ? fromBaseUnits(total, dec) : "…"}</b></span>
          <span>{tl("vested")}: <b className="tabular" dir="ltr">{meta ? fromBaseUnits(vested, dec) : "…"}</b></span>
          <span>{tl("claimed")}: <b className="tabular" dir="ltr">{meta ? fromBaseUnits(claimed, dec) : "…"}</b></span>
          <span>{tl("ends")}: <b>{new Date(l.endAt).toLocaleDateString(locale)}</b></span>
        </div>
        <p className="text-fg-muted">{tl("beneficiary")}: <Address value={l.beneficiary} /> · {t("funder")}: <Address value={l.funder} /></p>
        {!!l.tranches.length && <p className="text-fg-subtle">{t("tranches")}: {l.tranches.map((x) => `${new Date(x.ts * 1000).toLocaleDateString(locale)} (${meta ? fromBaseUnits(BigInt(x.amount), dec) : "…"})`).join(" · ")}</p>}
        {me === l.beneficiary && (!wallet.publicKey ? <WalletButton variant="secondary" className="justify-self-start" /> : <Button size="sm" onClick={claim} loading={busy} disabled={claimable === 0n || !meta} data-testid="lock-claim">{t("claim", { amount: meta ? fromBaseUnits(claimable, dec) : "…" })}</Button>)}
      </CardContent>
    </Card>
  );
}

type Tranche = { days: string; amount: string };
function CreateLock({ defaultMint, onCreated }: { defaultMint: string; onCreated: () => void }) {
  const t = useTranslations("curves.lockPage");
  const locale = useLocale();
  const tl = useTranslations("curves.locks");
  const te = useTranslations("curves.errors");
  const { network } = useNetwork();
  const { connection } = useConnection();
  const wallet = useWallet();
  const now = useNowSec(10_000);
  const [mint, setMint] = useState(defaultMint);
  useEffect(() => { if (defaultMint) setMint(defaultMint); }, [defaultMint]); // eslint-disable-line react-hooks/set-state-in-effect -- follow the lookup field
  const meta = useMintMeta(mint);
  const bal = useTokenBalance(isValidSolanaAddress(mint) ? mint : null);
  const [category, setCategory] = useState<LockCategory>("team");
  const [beneficiary, setBeneficiary] = useState("");
  const [mode, setMode] = useState<"linear" | "tranches">("linear");
  const [amount, setAmount] = useState("");
  const [cliffDays, setCliffDays] = useState("30");
  const [endDays, setEndDays] = useState("365");
  const [tranches, setTranches] = useState<Tranche[]>([{ days: "30", amount: "" }, { days: "90", amount: "" }]);
  const [busy, setBusy] = useState(false);

  const built = useMemo((): { args: CreateLockArgs; err: string | null } | null => {
    if (!meta || !wallet.publicKey) return null;
    const ben = beneficiary.trim() || wallet.publicKey.toBase58();
    if (!isValidSolanaAddress(ben)) return { args: null as unknown as CreateLockArgs, err: "beneficiary" };
    try {
      const day = 86_400;
      const tr = mode === "tranches" ? tranches.map((x) => ({ ts: now + Math.round(Number(x.days) * day), amount: toBaseUnits(x.amount || "0", meta.decimals) })) : [];
      const total = mode === "tranches" ? tr.reduce((a, x) => a + x.amount, 0n) : toBaseUnits(amount || "0", meta.decimals);
      const args: CreateLockArgs = {
        lockId: BigInt(now), category, beneficiary: new PublicKey(ben), total,
        startTs: now, cliffTs: now + Math.round(Number(cliffDays) * day), endTs: now + Math.round(Number(endDays) * day), tranches: tr,
      };
      const err = validateLockArgs(args, now) ?? (bal.balance != null && total > bal.balance ? "balance" : null);
      return { args, err };
    } catch { return { args: null as unknown as CreateLockArgs, err: "zero" }; }
  }, [meta, wallet.publicKey, beneficiary, mode, tranches, amount, cliffDays, endDays, category, now, bal.balance]);

  async function create() {
    if (!wallet.publicKey || !meta || !built || built.err) return;
    setBusy(true);
    try {
      const at = Math.floor(Date.now() / 1000);
      const shift = at - now; // keep the schedule relative to the moment of signing
      const args = { ...built.args, lockId: BigInt(Date.now()), startTs: built.args.startTs + shift, cliffTs: built.args.cliffTs + shift, endTs: built.args.endTs + shift, tranches: built.args.tranches.map((x) => ({ ...x, ts: x.ts + shift })) };
      const { lock, ixs } = buildCreateLock({ funder: wallet.publicKey, mint: new PublicKey(mint), tokenProgram: meta.program, args });
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, ixs);
      await confirmOrThrow(connection, signature, lastValidBlockHeight);
      await api(`/api/launchpad/locks?network=${network}&address=${lock.toBase58()}`).catch(() => {});
      toast.success(t("created"));
      setAmount("");
      onCreated();
    } catch (e) { toast.error(te(txErrorKey(e instanceof Error ? e.message : String(e)))); } finally { setBusy(false); }
  }

  return (
    <Card className="self-start" data-testid="lock-create">
      <CardHeader className="flex-col gap-1"><CardTitle className="flex items-center gap-2 text-base"><Lock className="size-4" /> {t("createTitle")}</CardTitle><CardDescription>{t("createDesc")}</CardDescription></CardHeader>
      <CardContent className="grid gap-3">
        <Field label={t("mintLabel")} htmlFor="lk-mint"><Input id="lk-mint" dir="ltr" value={mint} onChange={(e) => setMint(e.target.value.trim())} /></Field>
        {meta && <p className="text-xs text-fg-subtle" dir="ltr">{t("balance")}: {bal.balance != null ? fromBaseUnits(bal.balance, meta.decimals) : "—"}</p>}
        <Field label={t("category")} htmlFor="lk-cat">
          <Select id="lk-cat" value={category} onChange={(e) => setCategory(e.target.value as LockCategory)}>{LOCK_CATEGORIES.map((c) => <option key={c} value={c}>{tl(`category.${c}`)}</option>)}</Select>
        </Field>
        <Field label={t("beneficiary")} hint={t("beneficiaryHint")} htmlFor="lk-ben"><Input id="lk-ben" dir="ltr" value={beneficiary} onChange={(e) => setBeneficiary(e.target.value.trim())} placeholder={wallet.publicKey?.toBase58() ?? ""} /></Field>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 text-sm">
          {(["linear", "tranches"] as const).map((m) => <button key={m} type="button" onClick={() => setMode(m)} className={mode === m ? "rounded-lg bg-surface-3 py-1.5" : "py-1.5 text-fg-muted"}>{t(`mode.${m}`)}</button>)}
        </div>
        {mode === "linear" ? (
          <div className="grid grid-cols-3 gap-2">
            <Field label={t("amount")} htmlFor="lk-amt"><Input id="lk-amt" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} /></Field>
            <Field label={t("cliffDays")} htmlFor="lk-cliff"><Input id="lk-cliff" dir="ltr" inputMode="decimal" value={cliffDays} onChange={(e) => setCliffDays(e.target.value.replace(/[^\d.]/g, ""))} /></Field>
            <Field label={t("endDays")} htmlFor="lk-end"><Input id="lk-end" dir="ltr" inputMode="decimal" value={endDays} onChange={(e) => setEndDays(e.target.value.replace(/[^\d.]/g, ""))} /></Field>
          </div>
        ) : (
          <div className="grid gap-2">
            {tranches.map((x, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                <Field label={t("afterDays")} htmlFor={`lk-td-${i}`}><Input id={`lk-td-${i}`} dir="ltr" inputMode="decimal" value={x.days} onChange={(e) => setTranches(tranches.map((y, j) => j === i ? { ...y, days: e.target.value.replace(/[^\d.]/g, "") } : y))} /></Field>
                <Field label={t("amount")} htmlFor={`lk-ta-${i}`}><Input id={`lk-ta-${i}`} dir="ltr" inputMode="decimal" value={x.amount} onChange={(e) => setTranches(tranches.map((y, j) => j === i ? { ...y, amount: e.target.value.replace(/[^\d.]/g, "") } : y))} /></Field>
                <Button size="icon" variant="ghost" aria-label={t("remove")} onClick={() => setTranches(tranches.filter((_, j) => j !== i))} disabled={tranches.length <= 1}><Trash2 /></Button>
              </div>
            ))}
            <Button size="sm" variant="secondary" onClick={() => setTranches([...tranches, { days: "", amount: "" }])} disabled={tranches.length >= MAX_TRANCHES}><Plus /> {t("addTranche")}</Button>
          </div>
        )}
        {built?.err && <Notice tone="warning"><span data-testid="lock-error">{te(`lock.${built.err}`)}</span></Notice>}
        <Notice tone="warning">{t("irreversible")}</Notice>
        {!wallet.publicKey ? <WalletButton /> : <Button onClick={create} loading={busy} disabled={!built || !!built.err} data-testid="lock-submit"><Lock /> {t("submit")}</Button>}
        <p className="text-[11px] text-fg-subtle">{t("tokenNote", { n: formatNumber(MAX_TRANCHES, locale) })}</p>
      </CardContent>
    </Card>
  );
}
