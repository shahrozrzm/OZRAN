"use client";
import { deviceStore } from "@/lib/client/device-store";
import { useTxText } from "@/components/shell/use-tx-text";
import { useLinkedWallet } from "@/components/shell/use-linked-wallet";
import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { AnimatePresence, motion } from "motion/react";
import { useDeviceReducedMotion } from "@/lib/client/reduced-motion";
import { toast } from "sonner";
import { AlertTriangle, Check, CheckCircle2, ExternalLink, ImagePlus, Loader2, Lock, ShieldAlert, Upload, X } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Address, ErrorState, Notice, Switch } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { CostTable } from "./cost-table";
import { LookalikeCheck } from "./lookalike-check";
import { SigningNotes } from "@/components/shell/signing-notes";
import { WalletButton, useWalletSignIn } from "@/components/shell/wallet-button";
import { useAuth } from "@/components/providers/auth-provider";
import { useNetwork } from "@/components/providers/network-provider";
import { MainnetClosed } from "@/components/shell/mainnet-closed";
import { isServiceOpen } from "@/lib/mainnet-services";
import { api } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-fetch";
import { sendWithWallet, waitForConfirmation } from "@/lib/client/send-tx";
import { agreedFee } from "@/lib/fee-treasuries";
import { addPending, openCreation, removePending, resumePending } from "@/lib/client/pending-creations";
import { buildCreateTokenInstructions, LIMITS, mintAccountSize, parseAmount, type TokenPlan } from "@/lib/solana/token-builder";
import { creationAccountSizes } from "@/lib/solana/creation-cost";
import { explorerUrl } from "@/lib/solana/constants";
import { cn, formatNumber } from "@/lib/utils";

type Form = {
  program: TokenPlan["program"];
  name: string; symbol: string; decimals: number; supply: string;
  description: string; image: string; website: string; twitter: string; telegram: string; discord: string; category: string;
  revokeMint: boolean; revokeFreeze: boolean; immutableMeta: boolean;
};
const EMPTY: Form = { program: "SPL_TOKEN", name: "", symbol: "", decimals: 6, supply: "", description: "", image: "", website: "", twitter: "", telegram: "", discord: "", category: "", revokeMint: false, revokeFreeze: false, immutableMeta: false };
const DRAFT_KEY = "ozran.tokenDraft";
const STEPS = ["basics", "supply", "metadata", "authorities", "network", "review"] as const;
type Phase = "idle" | "preparing" | "signing" | "confirming" | "verifying" | "done" | "error";
const U64_MAX = 18_446_744_073_709_551_615n;
const bytes = (s: string) => new TextEncoder().encode(s).length;
const isUrl = (s: string) => !s || /^https:\/\/[^\s]+$/.test(s);

function stepErrors(step: number, f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  if (step === 0) {
    if (!f.name.trim()) e.name = "required"; else if (bytes(f.name) > LIMITS.name) e.name = "tooLong";
    if (!f.symbol.trim()) e.symbol = "required"; else if (bytes(f.symbol) > LIMITS.symbol) e.symbol = "tooLong"; else if (!/^[\p{L}\p{N}$._-]+$/u.test(f.symbol)) e.symbol = "symbolChars";
  }
  if (step === 1) {
    const base = parseAmount(f.supply, f.decimals);
    if (!f.supply.trim()) e.supply = "required"; else if (base == null) e.supply = "supplyFormat"; else if (base <= 0n) e.supply = "supplyPositive"; else if (base > U64_MAX) e.supply = "supplyMax";
  }
  if (step === 2) {
    for (const k of ["website", "twitter", "telegram", "discord"] as const) if (!isUrl(f[k])) e[k] = "httpsUrl";
    if (f.image && !isUrl(f.image) && !f.image.startsWith("/api/uploads/")) e.image = "httpsUrl";
    if (f.description.length > 1000) e.description = "tooLong";
  }
  return e;
}

type Sent = { creationId: string; mint: string; signature: string };

export function CreateWizard() {
  const t = useTranslations("creator");
  const tc = useTranslations("common");
  const txText = useTxText();
  const locale = useLocale();
  const reduce = useDeviceReducedMotion();
  const { user, refresh } = useAuth();
  const wallet = useWallet();
  const { ensureLinked } = useLinkedWallet();
  const { connection } = useConnection();
  const { network } = useNetwork();
  const open = isServiceOpen("token-creation", network);
  const link = useWalletSignIn();

  const [form, setForm] = useState<Form>(EMPTY);
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState(false);
  const [ackFor, setAckFor] = useState<string | null>(null);
  const signer = `${network}:${wallet.publicKey?.toBase58() ?? ""}`;
  const ack = ackFor === signer; // acknowledged for one network and wallet: switching either resets it
  const [phase, setPhase] = useState<Phase>("idle");
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ mint: string; signature: string; tokenId?: string | null; status: string } | null>(null);
  const { data: fee, error: feeError, refresh: loadFee, setData: setFee } = useApi<{ lamports: string; treasury: string | null }>(`/api/tokens/fees?network=${network}`);
  // Sent by the wallet, final status not known: "try again" asks about this one and never makes a second token (BUG-070).
  const [sent, setSent] = useState<Sent | null>(null);
  const [rent, setRent] = useState<number | null>(null);

  useEffect(() => {
    // Restoring a saved draft must happen after mount (localStorage is unavailable during SSR).
    let saved: Partial<Form> = {};
    try { saved = JSON.parse(deviceStore.getItem(DRAFT_KEY) ?? "{}"); } catch {}
    // On a slow connection the fields can be filled before this code runs. That text is newer than the draft, so it stays.
    const typed: Partial<Form> = {};
    const name = document.querySelector<HTMLInputElement>("#tk-name")?.value, symbol = document.querySelector<HTMLInputElement>("#tk-symbol")?.value;
    if (name) typed.name = name;
    if (symbol) typed.symbol = symbol.toUpperCase();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm({ ...EMPTY, ...saved, ...typed });
  }, []);
  // The untouched start value is never saved: it would replace the draft before the draft has been read.
  useEffect(() => { if (form !== EMPTY && phase === "idle") deviceStore.setItem(DRAFT_KEY, JSON.stringify(form)); }, [form, phase]);
  // A creation sent by the wallet on an earlier visit whose page closed before the server recorded it (BUG-005).
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    resumePending(deviceStore, (p) => api<{ creation: { status: string } }>(`/api/tokens/creations/${p.creationId}/submit`, { method: "POST", json: { signature: p.signature, mint: p.mint } }).then((r) => r.creation))
      .then((done) => {
        done.forEach((p) => toast.success(t("successTitle", { symbol: p.symbol })));
        // That token exists: its text must not stay in the form, one press away from a second one (BUG-131).
        if (done.length) setForm((f) => {
          if (!done.some((p) => p.symbol === f.symbol.trim())) return f;
          deviceStore.removeItem(DRAFT_KEY);
          return EMPTY;
        });
      })
      .catch(() => {});
  }, [userId, t]);

  // The deposits (rent) for the accounts the creation opens, at the network's rate of today.
  useEffect(() => {
    if (step < 4) return;
    const dummy = Keypair.generate().publicKey;
    const sizes = creationAccountSizes({ program: form.program, name: form.name.trim() || "x", symbol: form.symbol.trim() || "x", uri: `${window.location.origin}/api/tokens/metadata/${"c".repeat(25)}` }, dummy, wallet.publicKey ?? dummy);
    Promise.all(sizes.map((s) => connection.getMinimumBalanceForRentExemption(s))).then((r) => setRent(r.reduce((a, b) => a + b, 0))).catch(() => setRent(null));
  }, [step, form.program, form.name, form.symbol, connection, wallet.publicKey]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const errors = touched ? stepErrors(step, form) : {};
  const errMsg = (k: keyof Form) => (errors[k] ? t(`errors.${errors[k]}`, { max: k === "name" ? LIMITS.name : LIMITS.symbol }) : undefined);
  const baseSupply = parseAmount(form.supply, form.decimals);
  const linked = !!wallet.publicKey && !!user?.wallets.some((w) => w.address === wallet.publicKey!.toBase58());
  // The treasury wallet creating a token pays itself nothing, so no fee is shown or charged (the server applies the same rule).
  // null: not known (loading, or the request failed). Never shown as "no fee", and nothing can be created until it is known.
  const feeLamports = !fee ? null : fee.treasury && wallet.publicKey?.toBase58() === fee.treasury ? 0n : BigInt(fee.lamports);
  // Explicit consent to the exact fee shown; changing network or amount resets it.
  const [feeOkFor, setFeeOkFor] = useState<string | null>(null);
  const feeKey = `${signer}:${feeLamports}`;
  const feeOk = feeLamports === 0n || (feeLamports !== null && feeOkFor === feeKey);

  const next = () => {
    setTouched(true);
    if (Object.keys(stepErrors(step, form)).length) return;
    setTouched(false);
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const [uploading, setUploading] = useState(false);
  async function upload(file: File) {
    if (file.size > 2 * 1024 * 1024) return toast.error(t("errors.imageSize"));
    const fd = new FormData();
    fd.append("file", file);
    setUploading(true);
    try {
      const r = await api<{ url: string }>("/api/uploads", { method: "POST", body: fd });
      set("image", r.url);
    } catch (e) { toast.error((e as Error).message); } finally { setUploading(false); }
  }

  async function create() {
    if (!wallet.publicKey || !baseSupply) return;
    setErr(null);
    setPhase("preparing");
    try {
      await ensureLinked();
      // Made before prepare so the server knows the mint before signing and can find the transaction itself (BUG-005).
      const mint = Keypair.generate();
      const prep = await api<{ creationId: string; uri: string; fee: { lamports: string; treasury: string | null } }>("/api/tokens/prepare", {
        method: "POST",
        json: { network, program: form.program, wallet: wallet.publicKey.toBase58(), mint: mint.publicKey.toBase58(), name: form.name.trim(), symbol: form.symbol.trim(), decimals: form.decimals, supply: baseSupply.toString(), description: form.description, image: form.image, website: form.website, twitter: form.twitter, telegram: form.telegram, discord: form.discord, category: form.category, revokeMint: form.revokeMint, revokeFreeze: form.revokeFreeze, immutableMeta: form.immutableMeta, mainnetAcknowledged: network === "mainnet" ? ack : undefined, acceptedFeeLamports: feeLamports ? feeLamports.toString() : undefined },
      });
      const plan: TokenPlan = { program: form.program, name: form.name.trim(), symbol: form.symbol.trim(), uri: prep.uri, decimals: form.decimals, supplyBaseUnits: baseSupply, revokeMint: form.revokeMint, revokeFreeze: form.revokeFreeze, immutableMetadata: form.immutableMeta, fee: agreedFee(prep.fee, feeLamports ?? 0n) };
      const { rentBytes } = mintAccountSize(plan, mint.publicKey, wallet.publicKey);
      const mintRent = await connection.getMinimumBalanceForRentExemption(rentBytes);
      setPhase("signing");
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, buildCreateTokenInstructions(plan, { wallet: wallet.publicKey, mint: mint.publicKey }, mintRent, network), [mint]);
      const creation: Sent = { creationId: prep.creationId, mint: mint.publicKey.toBase58(), signature };
      setSent(creation);
      // Kept until the server gives a final status, so closing the page now does not lose the creation.
      addPending(deviceStore, { creationId: prep.creationId, mint: mint.publicKey.toBase58(), signature, network, symbol: form.symbol.trim() });
      setResult({ mint: mint.publicKey.toBase58(), signature, status: "SUBMITTED" });
      setPhase("confirming");
      // Whatever the outcome (confirmed, failed, expired, timed out), the server checks the chain itself and
      // records the creation as CONFIRMED or FAILED, so the draft is never marked done on a failed transaction.
      await waitForConfirmation(connection, signature, lastValidBlockHeight).catch(() => false);
      await settle(creation);
    } catch (e) {
      fail(e);
    }
  }

  function fail(e: unknown) {
    const m = (e as Error).message;
    if ((e as { code?: string }).code === "FEE_CHANGED") {
      // Show the new amount and ask again; nothing was signed or sent.
      const d = (e as { details?: { lamports?: string } }).details;
      if (d?.lamports) setFee((f) => (f ? { ...f, lamports: d.lamports! } : f));
      setFeeOkFor(null);
      setErr(t("fee.changed"));
    } else setErr(/reject/i.test(m) && !m.startsWith("TX_REJECTED") ? t("errors.rejected") : m === "INSUFFICIENT_FUNDS" ? t("errors.insufficient", { network: network === "mainnet" ? "Mainnet" : "Devnet" }) : txText(m));
    setPhase("error");
  }

  /** Asks the server for the final status of a creation the wallet has already sent. */
  async function settle(p: Sent) {
    setErr(null);
    setPhase("verifying");
    try {
      let r = await api<{ creation: { status: string; tokenId: string | null; error: string | null } }>(`/api/tokens/creations/${p.creationId}/submit`, { method: "POST", json: { signature: p.signature, mint: p.mint } });
      for (let i = 0; i < 20 && r.creation.status === "SUBMITTED"; i++) {
        await new Promise((res) => setTimeout(res, 3000));
        r = await api(`/api/tokens/creations/${p.creationId}`);
      }
      setResult({ mint: p.mint, signature: p.signature, tokenId: r.creation.tokenId, status: r.creation.status });
      if (r.creation.status !== "SUBMITTED") { removePending(deviceStore, p.creationId); setSent(null); }
      if (r.creation.status === "CONFIRMED") {
        deviceStore.removeItem(DRAFT_KEY);
        setPhase("done");
      } else {
        setErr(r.creation.error ?? t(`status.${r.creation.status}`));
        setPhase("error");
      }
    } catch (e) { fail(e); }
  }

  if (phase === "done" && result) return <Success result={result} network={network} symbol={form.symbol} paidFee={!!feeLamports} onAnother={() => { setForm(EMPTY); setStep(0); setPhase("idle"); setResult(null); }} />;

  const busy = phase !== "idle" && phase !== "error";
  const costs = (
    <>
      <CostTable rent={rent} feeLamports={feeLamports} program={form.program} network={network} />
      {feeError && <ErrorState message={feeError.message} onRetry={loadFee} />}
    </>
  );
  // Same props on server and client (reduced motion only zeroes the duration), so hydration matches.
  const motionProps = { initial: { opacity: 0, x: 12 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -12 }, transition: { duration: reduce ? 0 : 0.2 } };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr_300px] [&>*]:min-w-0">
      <nav aria-label={t("stepsLabel")} className="lg:sticky lg:top-24 lg:self-start">
        <ol className="relative flex justify-between gap-1 overflow-x-auto pb-1 lg:justify-start lg:flex-col lg:gap-1 scrollbar-thin">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button disabled={i > step || busy} onClick={() => setStep(i)} aria-current={i === step ? "step" : undefined}
                className={cn("flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-2 py-2.5 sm:px-3 text-start text-sm transition-colors", i === step ? "bg-surface-2 text-fg" : i < step ? "text-fg-muted hover:text-fg" : "text-fg-subtle")}>
                <span className={cn("grid size-6 shrink-0 place-items-center rounded-full border text-xs tabular", i < step ? "border-accent bg-accent text-accent-fg" : i === step ? "border-accent text-accent" : "border-border-strong")}>{i < step ? <Check className="size-3.5" /> : formatNumber(i + 1, locale)}</span>
                <span className={cn(i !== step && "max-sm:sr-only")}>{t(`steps.${s}`)}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <Card className="p-5 sm:p-7">
        {!open && <MainnetClosed className="mb-6" />}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} {...motionProps}>
            <h2 className="font-display text-xl font-semibold">{t(`steps.${STEPS[step]}`)}</h2>
            <p className="mb-6 mt-1 text-sm text-fg-muted">{t(`stepDesc.${STEPS[step]}`)}</p>

            {step === 0 && (
              <div className="grid gap-5">
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">{t("program")}</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(["SPL_TOKEN", "TOKEN_2022"] as const).map((p) => (
                      <label key={p} className={cn("cursor-pointer rounded-xl border p-4 transition-colors", form.program === p ? "border-accent bg-surface-2" : "border-border hover:border-border-strong")}>
                        <input type="radio" name="program" value={p} checked={form.program === p} onChange={() => set("program", p)} className="sr-only" />
                        <span className="flex items-center justify-between font-medium">{t(`programs.${p}.title`)} {form.program === p && <CheckCircle2 className="size-4 text-accent" />}</span>
                        <span className="mt-1 block text-xs text-fg-muted">{t(`programs.${p}.desc`)}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label={t("name")} htmlFor="tk-name" error={errMsg("name")} hint={`${formatNumber(bytes(form.name), locale)} / ${formatNumber(LIMITS.name, locale)}`}><Input id="tk-name" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder={t("namePh")} /></Field>
                  <Field label={t("symbol")} htmlFor="tk-symbol" error={errMsg("symbol")} hint={`${formatNumber(bytes(form.symbol), locale)} / ${formatNumber(LIMITS.symbol, locale)}`}><Input id="tk-symbol" value={form.symbol} onChange={(e) => set("symbol", e.target.value.toUpperCase())} placeholder="OZRN" className="font-mono uppercase" /></Field>
                </div>
                <LookalikeCheck name={form.name} symbol={form.symbol} network={network} />
                <Field label={t("decimals")} htmlFor="tk-dec" hint={t("decimalsHint")}>
                  <Select id="tk-dec" value={form.decimals} onChange={(e) => set("decimals", Number(e.target.value))}>
                    {Array.from({ length: 10 }, (_, i) => <option key={i} value={i}>{i}{i === 6 ? ` · ${t("recommended")}` : i === 9 ? " · SOL" : ""}</option>)}
                  </Select>
                </Field>
              </div>
            )}

            {step === 1 && (
              <div className="grid gap-5">
                <Field label={t("supply")} htmlFor="tk-supply" error={errMsg("supply")} hint={t("supplyHint")}>
                  <Input id="tk-supply" inputMode="decimal" value={form.supply} onChange={(e) => set("supply", e.target.value)} placeholder="1000000000" className="font-mono" />
                </Field>
                {baseSupply != null && baseSupply > 0n && baseSupply <= U64_MAX && (
                  <div className="rounded-xl border border-border bg-surface-2/50 p-4 text-sm">
                    <div className="flex justify-between gap-4"><span className="text-fg-muted">{t("supplyDisplay")}</span><span className="tabular">{formatNumber(Number(form.supply.replace(/[,_\s]/g, "")), locale, { maxFrac: form.decimals })} {form.symbol}</span></div>
                    <div className="mt-2 flex justify-between gap-4"><span className="text-fg-muted">{t("supplyBase")}</span><span className="break-all font-mono text-xs">{baseSupply.toString()}</span></div>
                  </div>
                )}
                <Notice tone="neutral">{t("supplyNote")}</Notice>
              </div>
            )}

            {step === 2 && (
              <div className="grid gap-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  <div className="grid size-28 shrink-0 place-items-center overflow-hidden rounded-2xl border border-dashed border-border-strong bg-surface-2">
                    {form.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={form.image} alt={t("imagePreview")} className="size-full object-cover" />
                    ) : <ImagePlus className="size-6 text-fg-subtle" />}
                  </div>
                  <div className="flex-1 space-y-3">
                    <div className="flex flex-wrap gap-2">
                      <Button asChild variant="secondary" size="sm"><label className="cursor-pointer">{uploading ? <Loader2 className="animate-spin" /> : <Upload />} {t("uploadImage")}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={!!uploading} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(file); }} /></label></Button>
                      {form.image && <Button variant="ghost" size="sm" onClick={() => set("image", "")}><X /> {tc("remove")}</Button>}
                    </div>
                    <Field label={t("imageUrl")} htmlFor="tk-img" error={errMsg("image")} hint={t("imageHint")}><Input id="tk-img" value={form.image.startsWith("/api/") ? "" : form.image} onChange={(e) => set("image", e.target.value)} placeholder="https://…" /></Field>
                  </div>
                </div>
                <Field label={t("descriptionLabel")} htmlFor="tk-desc" error={errMsg("description")} hint={`${formatNumber(form.description.length, locale)} / ${formatNumber(1000, locale)}`}><Textarea id="tk-desc" rows={4} value={form.description} onChange={(e) => set("description", e.target.value)} /></Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  {(["website", "twitter", "telegram", "discord"] as const).map((k) => (
                    <Field key={k} label={t(k)} htmlFor={`tk-${k}`} error={errMsg(k)}><Input id={`tk-${k}`} value={form[k]} onChange={(e) => set(k, e.target.value)} placeholder="https://…" /></Field>
                  ))}
                </div>
                <Field label={`${t("category")} (${tc("optional")})`} htmlFor="tk-cat"><Input id="tk-cat" value={form.category} maxLength={32} onChange={(e) => set("category", e.target.value)} /></Field>
                <Notice tone="neutral">{t("metadataHosting")}</Notice>
              </div>
            )}

            {step === 3 && (
              <div className="grid gap-3">
                {([["revokeMint", "mint"], ["revokeFreeze", "freeze"], ["immutableMeta", "immutable"]] as const).map(([k, key]) => (
                  <div key={k} className={cn("rounded-xl border p-4 transition-colors", form[k] ? "border-warning/50 bg-warning/5" : "border-border")}>
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-medium">{t(`auth.${key}.title`)}</p>
                        <p className="mt-1 text-sm text-fg-muted">{t(`auth.${key}.desc`)}</p>
                      </div>
                      <Switch checked={form[k]} onCheckedChange={(v) => set(k, v)} aria-label={t(`auth.${key}.title`)} />
                    </div>
                    <p className="mt-3 flex items-center gap-2 text-xs">{form[k] ? <><Lock className="size-3.5 text-warning" /> <span className="text-warning">{t(`auth.${key}.on`)}</span></> : <span className="text-fg-subtle">{t(`auth.${key}.off`)}</span>}</p>
                  </div>
                ))}
                <Notice tone="warning" icon={<ShieldAlert className="size-4" />}>{t("authIrreversible")}</Notice>
              </div>
            )}

            {step === 4 && (
              <div className="grid gap-5">
                <div className="flex items-center justify-between rounded-xl border border-border p-4">
                  <div><p className="text-sm text-fg-muted">{tc("network")}</p><p className="mt-0.5 font-medium">{network === "mainnet" ? tc("mainnet") : tc("devnet")}</p></div>
                  <Badge tone={network === "mainnet" ? "warning" : "neutral"}>{network === "mainnet" ? t("realFunds") : t("testOnly")}</Badge>
                </div>
                <p className="text-sm text-fg-muted">{t("switchHint")}{!isServiceOpen("token-creation") && ` ${t("mainnetDisabled")}`}</p>
                {costs}
                {network === "mainnet" && (
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-warning/40 bg-warning/5 p-4 text-sm">
                    <input type="checkbox" checked={ack} onChange={(e) => setAckFor(e.target.checked ? signer : null)} className="mt-0.5 size-4 accent-[var(--accent)]" />
                    <span>{t("mainnetAck")}</span>
                  </label>
                )}
              </div>
            )}

            {step === 5 && (
              <div className="grid gap-5">
                <dl className="divide-y divide-border rounded-xl border border-border text-sm">
                  {[
                    [t("program"), t(`programs.${form.program}.title`)],
                    [t("name"), form.name], [t("symbol"), form.symbol], [t("decimals"), form.decimals],
                    [t("supply"), baseSupply ? `${form.supply} ${form.symbol}` : "—"],
                    [tc("network"), network === "mainnet" ? tc("mainnet") : tc("devnet")],
                    [t("auth.mint.title"), form.revokeMint ? t("revoked") : t("kept")],
                    [t("auth.freeze.title"), form.revokeFreeze ? t("revoked") : t("kept")],
                    [t("auth.immutable.title"), form.immutableMeta ? t("immutable") : t("mutable")],
                  ].map(([k, v]) => <div key={String(k)} className="flex justify-between gap-4 px-4 py-3"><dt className="text-fg-muted">{k}</dt><dd className="text-end font-medium">{v}</dd></div>)}
                </dl>
                {costs}
                {!!feeLamports && (
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-accent/30 bg-accent/5 p-4 text-sm" data-testid="fee-consent">
                    <input type="checkbox" checked={feeOk} onChange={(e) => setFeeOkFor(e.target.checked ? feeKey : null)} className="mt-0.5 size-4 accent-[var(--accent)]" />
                    <span>
                      {t("fee.consent", { amount: (Number(feeLamports) / LAMPORTS_PER_SOL).toLocaleString(locale, { maximumFractionDigits: 9 }) })}{" "}
                      <Link href="/legal/terms#fees" className="text-accent underline" target="_blank">{t("fee.terms")}</Link>
                    </span>
                  </label>
                )}
                {!user ? <Notice tone="signal">{t("needSignIn")} <Link href="/auth?next=/app/create" className="ms-1 text-accent underline">{tc("signIn")}</Link></Notice>
                  : !wallet.publicKey ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"><span className="text-sm">{tc("walletRequired")}</span><WalletButton /></div>
                  : !linked ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"><span className="text-sm">{t("needLink")}</span><Button variant="secondary" size="sm" loading={link.busy} onClick={async () => { if (await link.run("link")) await refresh(); }}>{t("linkWallet")}</Button></div>
                  : <p className="text-sm text-fg-muted">{t("signingWith")} <Address value={wallet.publicKey.toBase58()} className="inline-flex" /></p>}
                {phase === "idle" && <SigningNotes network={network} />}
                {phase !== "idle" && <Progress phase={phase} result={result} network={network} />}
                {err && <Notice tone="negative" icon={<AlertTriangle className="size-4" />} title={t("failed")}>{err}</Notice>}
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {step === STEPS.length - 1 && linked && <StillNeeded className="mt-6" items={[[!!feeLamports && !feeOk, tc("tickAbove")]]} />}
        <div className="mt-8 flex items-center justify-between gap-3 border-t border-border pt-5">
          <Button variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || busy}>{tc("back")}</Button>
          {step < STEPS.length - 1 ? (
            <Button variant="metal" onClick={next} disabled={step === 4 && network === "mainnet" && !ack}>{tc("continue")}</Button>
          ) : (
            <Button variant="metal" size="lg" loading={busy} disabled={!open || !linked || !baseSupply || (network === "mainnet" && !ack) || !feeOk} onClick={() => { const before = sent ?? openCreation(deviceStore, network, form.symbol); if (before) void settle(before); else void create(); }}>{phase === "error" ? tc("retry") : t("create")}</Button>
          )}
        </div>
      </Card>

      <aside aria-label={t("preview")} className="lg:sticky lg:top-24 lg:self-start">
        <Card className="p-5">
          <p className="mb-4 text-xs font-medium uppercase tracking-[0.16em] text-fg-subtle">{t("preview")}</p>
          <div className="flex items-center gap-3">
            <div className="grid size-12 place-items-center overflow-hidden rounded-full bg-surface-3 text-xs font-semibold">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {form.image ? <img src={form.image} alt="" className="size-full object-cover" /> : (form.symbol || "?").slice(0, 2)}
            </div>
            <div className="min-w-0"><p className="truncate font-display font-semibold">{form.name || t("namePh")}</p><p className="font-mono text-xs text-fg-muted">{form.symbol || "SYMBOL"}</p></div>
          </div>
          <dl className="mt-5 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-fg-muted">{t("supply")}</dt><dd className="tabular">{form.supply || "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-fg-muted">{t("decimals")}</dt><dd>{form.decimals}</dd></div>
            <div className="flex justify-between"><dt className="text-fg-muted">{t("standard")}</dt><dd>{form.program === "TOKEN_2022" ? "Token-2022" : "SPL"}</dd></div>
          </dl>
          <div className="mt-5 flex flex-wrap gap-1.5">
            <Badge tone={form.revokeMint ? "positive" : "neutral"}>{form.revokeMint ? t("badges.fixedSupply") : t("badges.mintable")}</Badge>
            <Badge tone={form.revokeFreeze ? "positive" : "neutral"}>{form.revokeFreeze ? t("badges.noFreeze") : t("badges.freezable")}</Badge>
            <Badge tone={form.immutableMeta ? "positive" : "neutral"}>{form.immutableMeta ? t("immutable") : t("mutable")}</Badge>
          </div>
        </Card>
      </aside>
    </div>
  );
}

function Progress({ phase, result, network }: { phase: Phase; result: { signature: string } | null; network: "devnet" | "mainnet" }) {
  const t = useTranslations("creator");
  const order: Phase[] = ["preparing", "signing", "confirming", "verifying"];
  const idx = phase === "error" ? -1 : order.indexOf(phase);
  return (
    <ol className="space-y-2 rounded-xl border border-border p-4 text-sm" aria-live="polite">
      {order.map((p, i) => (
        <li key={p} className="flex items-center gap-3">
          {i < idx ? <CheckCircle2 className="size-4 text-positive" /> : i === idx ? <Loader2 className="size-4 animate-spin text-accent" /> : <span className="size-4 rounded-full border border-border-strong" />}
          <span className={i <= idx ? "text-fg" : "text-fg-subtle"}>{t(`phase.${p}`)}</span>
        </li>
      ))}
      {result && <li className="pt-1 text-xs"><a href={explorerUrl("tx", result.signature, network)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">{t("viewTx")} <ExternalLink className="size-3" /></a></li>}
    </ol>
  );
}

function Success({ result, network, symbol, onAnother, paidFee }: { paidFee?: boolean; result: { mint: string; signature: string; tokenId?: string | null }; network: "devnet" | "mainnet"; symbol: string; onAnother: () => void }) {
  const t = useTranslations("creator");
  const links = useMemo(() => [
    { href: explorerUrl("tx", result.signature, network), label: t("viewTx") },
    { href: explorerUrl("address", result.mint, network), label: t("viewMint") },
  ], [result, network, t]);
  return (
    <Card className="mx-auto max-w-xl p-8 text-center">
      <div className="mx-auto mb-5 grid size-14 place-items-center rounded-full bg-positive/10 text-positive"><CheckCircle2 className="size-7" /></div>
      <h2 className="font-display text-2xl font-semibold">{t("successTitle", { symbol })}</h2>
      <p className="mt-2 text-sm text-fg-muted">{t("successDesc")}</p>
      <div className="mt-6 rounded-xl border border-border p-4 text-start text-sm">
        <p className="text-xs text-fg-subtle">{t("mintAddress")}</p>
        <Address value={result.mint} head={10} tail={10} className="mt-1" />
      </div>
      <div className="mt-4 flex flex-wrap justify-center gap-3 text-sm">
        {links.map((l) => <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">{l.label} <ExternalLink className="size-3.5" /></a>)}
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button asChild variant="metal"><Link href={`/app/trade?mint=${result.mint}&network=${network}`} data-testid="make-tradable">{t("makeTradable")}</Link></Button>
        {result.tokenId && <Button asChild variant="secondary"><Link href={`/app/tokens/${result.tokenId}`}>{t("manage")}</Link></Button>}
        <Button asChild variant="secondary"><Link href={`/app/scanner/token?address=${result.mint}&network=${network}`}>{t("scanIt")}</Link></Button>
        {paidFee && <Button asChild variant="secondary"><Link href="/app/receipts">{t("fee.receipt")}</Link></Button>}
        <Button variant="ghost" onClick={onAnother}>{t("another")}</Button>
      </div>
    </Card>
  );
}
