"use client";
/**
 * Launch wizard for a bonding-curve launch. Six steps (start, token, mechanics, protection, liquidity, review), each
 * reachable again without losing input. All numbers come from the program's own maths (`planLaunch`), the cost
 * estimate from a real simulation, and the risk review from `analyzeLaunch`. Nothing is signed until the creator
 * presses the final button and approves in their wallet.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { toast } from "sonner";
import {
  AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, ExternalLink, Info, Lock, RotateCcw, Rocket, ShieldAlert, ShieldCheck, XCircle,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Notice, Skeleton } from "@/components/ui/misc";
import { WalletButton } from "@/components/shell/wallet-button";
import { EmergencyNotice, useEmergency } from "@/components/shell/use-emergency";
import { useNetwork } from "@/components/providers/network-provider";
import { useTokenBalance } from "@/components/trade/use-balance";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { sendWithWallet, confirmOrThrow } from "@/lib/client/send-tx";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { explorerUrl } from "@/lib/solana/constants";
import { cn, formatNumber, fromBaseUnits } from "@/lib/utils";
import { MAX_FEE_BPS, MIN_MIGRATION_RESERVE, buildCreateCurve, curveSolVaultPda, curveTokenVaultPda } from "@/lib/launchpad/curve";
import {
  BEGINNER_FIELDS, STEP_OF_ERROR, TEMPLATES, TEMPLATE_IDS, WIZARD_STEPS, parseSavedWizard, planLaunch,
  type LaunchForm, type TemplateId, type WizardStep,
} from "@/lib/launchpad/launch-plan";
import { analyzeLaunch, type IntelLevel } from "@/lib/launchpad/launch-intel";
import { estimateCost, type CostEstimate } from "@/lib/launchpad/launch-cost";
import { fmtPrice, txErrorKey, useNowSec } from "./shared";

type Config = { network: "devnet" | "mainnet"; enabled: boolean; deployed: boolean | null; programId: string; platformTreasury: string | null; platformFeeBps: number; ammConfig: string; autoMigration: boolean };
type MintInfo = { decimals: number; supply: bigint; mintAuthority: string | null; freezeAuthority: string | null; classic: boolean };
type Holder = { owner: string | null; amount: bigint };

const STORAGE_KEY = "ozran.launchWizard.v1";

function useMintInfo(mint: string) {
  const { connection } = useConnection();
  const [info, setInfo] = useState<MintInfo | null | "missing">(null);
  useEffect(() => {
    if (!isValidSolanaAddress(mint)) return;
    let live = true;
    connection.getParsedAccountInfo(new PublicKey(mint)).then((r) => {
      if (!live) return;
      const p = (r.value?.data as { parsed?: { type?: string; info?: { decimals: number; supply: string; mintAuthority: string | null; freezeAuthority: string | null } } } | undefined)?.parsed;
      if (!r.value || p?.type !== "mint" || !p.info) return setInfo("missing");
      setInfo({ decimals: p.info.decimals, supply: BigInt(p.info.supply), mintAuthority: p.info.mintAuthority, freezeAuthority: p.info.freezeAuthority, classic: r.value.owner.equals(TOKEN_PROGRAM_ID) });
    }).catch(() => live && setInfo("missing"));
    return () => { live = false; };
  }, [connection, mint]);
  return isValidSolanaAddress(mint) ? info : null;
}

/** Largest holders with their owners (two RPC calls). null when the lookup fails: shown as "not checked". */
function useHolders(mint: string, enabled: boolean) {
  const { connection } = useConnection();
  const [holders, setHolders] = useState<Holder[] | null | "loading">("loading");
  useEffect(() => {
    if (!enabled || !isValidSolanaAddress(mint)) return;
    let live = true;
    (async () => {
      const largest = await connection.getTokenLargestAccounts(new PublicKey(mint), "confirmed");
      const top = largest.value.slice(0, 5);
      const infos = await connection.getMultipleParsedAccounts(top.map((x) => x.address), { commitment: "confirmed" });
      return top.map((x, i) => {
        const owner = (infos.value[i]?.data as { parsed?: { info?: { owner?: string } } } | undefined)?.parsed?.info?.owner ?? null;
        return { owner, amount: BigInt(x.amount) };
      });
    })().then((h) => live && setHolders(h)).catch(() => live && setHolders(null));
    return () => { live = false; };
  }, [connection, mint, enabled]);
  return holders;
}

const levelIcon: Record<IntelLevel, typeof Info> = { risk: XCircle, caution: AlertTriangle, info: Info, good: ShieldCheck };
const levelTone: Record<IntelLevel, string> = { risk: "text-negative", caution: "text-warning", info: "text-fg-muted", good: "text-positive" };

export function CurveCreate() {
  const t = useTranslations("curves.create");
  const tw = useTranslations("curves.wizard");
  const te = useTranslations("curves.errors");
  const locale = useLocale();
  const params = useSearchParams();
  const { network } = useNetwork();
  const { connection } = useConnection();
  const wallet = useWallet();
  const now = useNowSec(5000);
  const cfg = useApi<Config>(`/api/launchpad/curve-config?network=${network}`);
  const { paused } = useEmergency("launchpadNew");

  const [mint, setMint] = useState(params.get("mint") ?? "");
  const [step, setStep] = useState<WizardStep>("start");
  const [visited, setVisited] = useState<Set<WizardStep>>(new Set(["start"]));
  const [template, setTemplate] = useState<TemplateId>("beginner");
  const [mode, setMode] = useState<"beginner" | "advanced">("beginner");
  const [f, setF] = useState<LaunchForm>(TEMPLATES.beginner);
  const [changed, setChanged] = useState<string[] | null>(null);
  const [restored, setRestored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [cost, setCost] = useState<{ key: string; value: CostEstimate } | null>(null);
  const [costBusy, setCostBusy] = useState(false);
  const [result, setResult] = useState<{ signature: string; curve: string; retained: bigint; decimals: number } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusPending = useRef(false);

  // Restore saved answers once; a mint in the URL wins over the saved one.
  useEffect(() => {
    const saved = parseSavedWizard(typeof window === "undefined" ? null : window.localStorage.getItem(STORAGE_KEY));
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount to avoid an SSR mismatch
      setF(saved.form); setTemplate(saved.template); setMode(saved.mode); setStep(saved.step);
      setVisited(new Set(WIZARD_STEPS.slice(0, WIZARD_STEPS.indexOf(saved.step) + 1)));
      if (!params.get("mint")) setMint(saved.mint);
    }
    setRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore once on mount
  }, []);
  useEffect(() => {
    if (!restored || result) return;
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, mint, template, mode, step, form: f })); } catch { /* storage full or blocked */ }
  }, [restored, result, mint, template, mode, step, f]);

  const info = useMintInfo(mint.trim());
  const bal = useTokenBalance(isValidSolanaAddress(mint.trim()) ? mint.trim() : null);
  const mi = info && info !== "missing" ? info : null;
  const holders = useHolders(mint.trim(), step === "review");

  const set = <K extends keyof LaunchForm>(k: K) => (v: LaunchForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const show = (k: keyof LaunchForm) => mode === "advanced" || BEGINNER_FIELDS.includes(k);

  const plan = useMemo(() => {
    if (!mi || bal.balance == null || !cfg.data) return null;
    return planLaunch(f, { balance: bal.balance, supply: mi.supply, decimals: mi.decimals, platformFeeBps: cfg.data.platformFeeBps, now });
  }, [mi, bal.balance, cfg.data, f, now]);
  const goodPlan = plan && !("error" in plan) ? plan : null;

  const intel = useMemo(() => {
    if (!goodPlan || !mi || bal.balance == null) return null;
    return analyzeLaunch({
      args: goodPlan.args, now, supply: mi.supply, walletBalance: bal.balance, deposit: goodPlan.deposit, sold: goodPlan.sold, poolSol: goodPlan.poolSol,
      startPrice: goodPlan.startPrice, gradPrice: goodPlan.gradPrice, mintAuthority: mi.mintAuthority, freezeAuthority: mi.freezeAuthority, classic: mi.classic,
      holders: holders === "loading" ? null : holders, creator: wallet.publicKey?.toBase58() ?? null,
    });
  }, [goodPlan, mi, bal.balance, now, holders, wallet.publicKey]);

  // The simulation result belongs to one exact configuration (start time excluded: it moves with the clock).
  const costKey = goodPlan ? JSON.stringify({ ...goodPlan.args, startTs: 0, mint, w: wallet.publicKey?.toBase58() }, (_, v) => (typeof v === "bigint" ? v.toString() : v)) : "";
  const currentCost = cost && cost.key === costKey ? cost.value : null;

  const mintOk = !!mi && mi.mintAuthority == null && mi.freezeAuthority == null && mi.classic;
  const ready = !!goodPlan && !goodPlan.err && !goodPlan.overBalance && mintOk && accepted && !paused && currentCost?.ok === true;
  const stepIndex = WIZARD_STEPS.indexOf(step);
  const canLeave = step !== "token" || (mintOk && (bal.balance ?? 0n) > 0n);

  const go = useCallback((s: WizardStep) => {
    setStep(s);
    setVisited((v) => new Set(v).add(s));
    focusPending.current = true; // moved to the new heading once the old step has left (onExitComplete)
  }, []);

  function applyTemplate(id: TemplateId) {
    const next = TEMPLATES[id];
    const diff = (Object.keys(next) as (keyof LaunchForm)[]).filter((k) => next[k] !== f[k]);
    setTemplate(id);
    setF(next);
    if (id === "custom" || id === "advanced") setMode("advanced");
    setChanged(diff);
  }

  function startOver() {
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    setF(TEMPLATES.beginner); setTemplate("beginner"); setMode("beginner"); setMint(""); setAccepted(false); setCost(null); setChanged(null);
    setVisited(new Set(["start"])); go("start");
  }

  async function simulate() {
    if (!wallet.publicKey || !goodPlan || !cfg.data) return;
    setCostBusy(true);
    try {
      const treasury = new PublicKey(cfg.data.platformTreasury ?? wallet.publicKey.toBase58());
      const mintKey = new PublicKey(mint.trim());
      const { curve, ixs } = buildCreateCurve({ creator: wallet.publicKey, mint: mintKey, platformTreasury: treasury, network: cfg.data.network, ammConfig: new PublicKey(cfg.data.ammConfig), args: { ...goodPlan.args, startTs: Math.floor(Date.now() / 1000) + Math.max(0, Math.round(Number(f.startDelayMin) || 0)) * 60 } });
      const value = await estimateCost(connection, wallet.publicKey, ixs, [curve, curveTokenVaultPda(curve), curveSolVaultPda(curve), getAssociatedTokenAddressSync(mintKey, wallet.publicKey)]);
      setCost({ key: costKey, value });
    } catch (e) {
      setCost({ key: costKey, value: { ok: false, reason: "simulation", detail: e instanceof Error ? e.message : String(e), logs: [] } });
    } finally { setCostBusy(false); }
  }
  // Run the simulation once when the review step opens with a valid plan, and again whenever the plan changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts an RPC simulation (external system); results arrive asynchronously
    if (step === "review" && wallet.publicKey && goodPlan && !goodPlan.err && !goodPlan.overBalance && mintOk && !currentCost && !costBusy) void simulate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on costKey
  }, [step, costKey, mintOk]);

  async function create() {
    if (!wallet.publicKey || !goodPlan || !cfg.data || !mi) return;
    setBusy(true);
    try {
      const treasury = new PublicKey(cfg.data.platformTreasury ?? wallet.publicKey.toBase58());
      // Re-stamp the start time at signing so a page left open does not send a stale start.
      const args = { ...goodPlan.args, startTs: Math.floor(Date.now() / 1000) + Math.max(0, Math.round(Number(f.startDelayMin) || 0)) * 60 };
      const { curve, ixs } = buildCreateCurve({ creator: wallet.publicKey, mint: new PublicKey(mint.trim()), platformTreasury: treasury, network: cfg.data.network, ammConfig: new PublicKey(cfg.data.ammConfig), args });
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, ixs);
      await confirmOrThrow(connection, signature, lastValidBlockHeight);
      await api(`/api/launchpad/curves/${curve.toBase58()}/sync`, { method: "POST", json: { network, signature } }).catch(() => {});
      try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      setResult({ signature, curve: curve.toBase58(), retained: goodPlan.retained, decimals: mi.decimals });
      toast.success(t("created"));
    } catch (e) {
      toast.error(te(txErrorKey(e instanceof Error ? e.message : String(e))));
    } finally { setBusy(false); }
  }

  if (cfg.loading && !cfg.data) return <Skeleton className="h-96" />;
  if (cfg.data && !cfg.data.enabled) return <Notice tone="warning" icon={<ShieldAlert />} title={t("mainnetOffTitle")}>{t("mainnetOff")}</Notice>;
  if (cfg.data && cfg.data.deployed === false) return <Notice tone="signal" title={t("notDeployedTitle")}>{t("notDeployed", { network })}</Notice>;
  const dec = mi?.decimals ?? 0;
  const sol = (lamports: bigint | number) => `${formatNumber(Number(lamports) / 1e9, locale, { maxFrac: 6 })} SOL`;

  if (result) {
    return (
      <Card data-testid="cc-result">
        <CardHeader className="flex-col gap-1">
          <CardTitle className="flex items-center gap-2 text-base"><CheckCircle2 className="size-5 text-positive" aria-hidden /> {tw("resultTitle")}</CardTitle>
          <CardDescription>{tw("resultBody", { network })}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <a className="inline-flex items-center gap-1.5 underline" href={explorerUrl("tx", result.signature, network)} target="_blank" rel="noreferrer">{tw("viewTx")} <ExternalLink className="size-3.5" aria-hidden /></a>
          <code className="break-all text-xs text-fg-subtle" dir="ltr">{result.signature}</code>
          <div className="flex flex-wrap gap-2">
            <Button asChild><Link href={`/app/launchpad/curves/${result.curve}`}><Rocket /> {tw("viewCurve")}</Link></Button>
            {result.retained > 0n && <Button asChild variant="outline"><Link href="/app/launchpad/locks"><Lock /> {tw("lockRetained", { amount: fromBaseUnits(result.retained, result.decimals) })}</Link></Button>}
            <Button variant="ghost" onClick={() => { setResult(null); startOver(); }}><RotateCcw /> {tw("createAnother")}</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const stepTitle = (s: WizardStep) => tw(`steps.${s}`);
  const nextBtn = (to: WizardStep) => (
    <Button onClick={() => go(to)} disabled={!canLeave} data-testid="cc-next">{tw("next")} <ArrowRight className="rtl:rotate-180" /></Button>
  );
  const navRow = (back: WizardStep, next?: React.ReactNode) => (
    <div className="flex justify-between gap-2">
      <Button variant="outline" onClick={() => go(back)} data-testid="cc-back"><ArrowLeft className="rtl:rotate-180" /> {tw("back")}</Button>
      {next}
    </div>
  );
  const fromTemplate = (k: keyof LaunchForm, label: string, value: string) =>
    !show(k) ? <div key={k} className="flex justify-between gap-3 border-b border-border/60 py-1 text-xs"><span className="text-fg-muted">{label}</span><span className="tabular" dir="ltr">{value}</span></div> : null;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]" data-testid="curve-create">
      <div className="grid min-w-0 grid-cols-1 content-start gap-5">
        <EmergencyNotice s="launchpadNew" />
        {cfg.data?.deployed === null && <Notice tone="warning" title={t("statusUnknownTitle")}>{t("statusUnknown")}</Notice>}

        <nav aria-label={tw("stepsLabel")} className="min-w-0">
          <p className="mb-2 text-xs text-fg-subtle">{tw("stepOf", { n: formatNumber(stepIndex + 1, locale), total: formatNumber(WIZARD_STEPS.length, locale) })}</p>
          <ol className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" data-testid="cc-steps">
            {WIZARD_STEPS.map((s, i) => {
              const reachable = visited.has(s) && (s !== "mechanics" && s !== "protection" && s !== "liquidity" && s !== "review" ? true : mintOk);
              return (
                <li key={s} className="shrink-0">
                  <button
                    type="button" onClick={() => reachable && go(s)} disabled={!reachable} aria-current={s === step ? "step" : undefined}
                    className={cn("flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal disabled:opacity-50",
                      s === step ? "border-signal bg-signal/15 text-fg" : "border-border text-fg-muted enabled:hover:bg-surface-2")}
                  >
                    <span className="grid size-5 place-items-center rounded-full bg-surface-2 text-[11px] tabular">{formatNumber(i + 1, locale)}</span>{stepTitle(s)}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <AnimatePresence mode="wait" initial={false} onExitComplete={() => { if (focusPending.current) { focusPending.current = false; headingRef.current?.focus(); } }}>
          <motion.div key={step} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18, ease: "easeOut" }} className="grid gap-5">
            <h2 ref={headingRef} tabIndex={-1} className="font-display text-lg font-semibold outline-none" data-testid="cc-step-title">{stepTitle(step)}</h2>

            {step === "start" && (
              <>
                <Card>
                  <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{tw("templateTitle")}</CardTitle><CardDescription>{tw("templateDesc")}</CardDescription></CardHeader>
                  <CardContent>
                    <div role="radiogroup" aria-label={tw("templateTitle")} className="grid gap-2 sm:grid-cols-2" data-testid="cc-templates">
                      {TEMPLATE_IDS.map((id) => (
                        <button
                          key={id} type="button" role="radio" aria-checked={template === id} onClick={() => applyTemplate(id)} data-testid={`cc-tpl-${id}`}
                          className={cn("grid gap-1 rounded-xl border p-3 text-start transition-[transform,border-color,background-color] duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal",
                            template === id ? "border-signal bg-signal/10" : "border-border [@media(hover:hover)]:hover:bg-surface-2")}
                        >
                          <span className="text-sm font-medium">{tw(`templates.${id}.title`)}</span>
                          <span className="text-xs text-fg-muted">{tw(`templates.${id}.body`)}</span>
                        </button>
                      ))}
                    </div>
                    {changed && changed.length > 0 && (
                      <p className="mt-3 text-xs text-fg-muted" role="status" data-testid="cc-template-changed">{tw("templateApplied", { count: changed.length })}</p>
                    )}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{tw("modeTitle")}</CardTitle><CardDescription>{tw(mode === "beginner" ? "modeBeginnerDesc" : "modeAdvancedDesc")}</CardDescription></CardHeader>
                  <CardContent>
                    <div role="radiogroup" aria-label={tw("modeTitle")} className="inline-flex rounded-full border border-border p-1">
                      {(["beginner", "advanced"] as const).map((m) => (
                        <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} data-testid={`cc-mode-${m}`}
                          className={cn("min-h-10 rounded-full px-4 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-signal", mode === m ? "bg-signal/20 text-fg" : "text-fg-muted")}>
                          {tw(`mode.${m}`)}
                        </button>
                      ))}
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{tw("walletTitle")}</CardTitle><CardDescription>{wallet.publicKey ? tw("walletConnected", { address: `${wallet.publicKey.toBase58().slice(0, 4)}…${wallet.publicKey.toBase58().slice(-4)}` }) : tw("walletNeeded")}</CardDescription></CardHeader>
                  {!wallet.publicKey && <CardContent><WalletButton /></CardContent>}
                </Card>
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="max-w-md text-xs text-fg-subtle">{tw("savedNotice")}</p>
                  {nextBtn("token")}
                </div>
              </>
            )}

            {step === "token" && (
              <>
                <Card>
                  <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{t("tokenTitle")}</CardTitle><CardDescription>{t("tokenDesc")} <Link href="/app/create" className="underline">{t("createTokenLink")}</Link></CardDescription></CardHeader>
                  <CardContent className="grid gap-3">
                    <Field label={t("mint")} htmlFor="cc-mint"><Input id="cc-mint" dir="ltr" value={mint} onChange={(e) => setMint(e.target.value.trim())} placeholder="Mint address" data-testid="cc-mint" /></Field>
                    {info === "missing" && <Notice tone="negative">{t("mintMissing")}</Notice>}
                    {mi && (
                      <ul className="grid gap-1 text-xs" data-testid="cc-mint-checks">
                        <Check ok={mi.mintAuthority == null} label={t("checks.mintAuthority")} />
                        <Check ok={mi.freezeAuthority == null} label={t("checks.freezeAuthority")} />
                        <Check ok={mi.classic} label={t("checks.classic")} />
                        <Check ok={(bal.balance ?? 0n) > 0n} label={t("checks.balance", { amount: bal.balance != null ? fromBaseUnits(bal.balance, dec) : "—" })} />
                      </ul>
                    )}
                    {!wallet.publicKey && <WalletButton />}
                  </CardContent>
                </Card>
                {navRow("start", nextBtn("mechanics"))}
              </>
            )}

            {step === "mechanics" && (
              <>
                <Card>
                  <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{t("curveTitle")}</CardTitle><CardDescription>{t("curveDesc")}</CardDescription></CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-2">
                    {show("curvePct") && <Num id="cc-pct" label={t("curvePct")} hint={tw("curvePctHint")} value={f.curvePct} onChange={set("curvePct")} />}
                    {show("graduationSol") && <Num id="cc-grad" label={t("graduationSol")} hint={t("graduationHint")} value={f.graduationSol} onChange={set("graduationSol")} />}
                    {show("virtualSol") && <Num id="cc-vs" label={t("virtualSol")} hint={t("virtualSolHint")} value={f.virtualSol} onChange={set("virtualSol")} />}
                    {show("sellThrough") && <Num id="cc-sell" label={t("sellThrough")} hint={t("sellThroughHint")} value={f.sellThrough} onChange={set("sellThrough")} />}
                    {show("reserve") && <Num id="cc-res" label={t("reserve")} hint={t("reserveHint", { min: Number(MIN_MIGRATION_RESERVE) / 1e9 })} value={f.reserve} onChange={set("reserve")} />}
                    {show("creatorFeePct") && <Num id="cc-cfee" label={t("creatorFee")} hint={t("creatorFeeHint", { max: MAX_FEE_BPS / 100 })} value={f.creatorFeePct} onChange={set("creatorFeePct")} />}
                    <div className="sm:col-span-2">
                      {fromTemplate("virtualSol", t("virtualSol"), `${f.virtualSol} SOL`)}
                      {fromTemplate("sellThrough", t("sellThrough"), `${f.sellThrough}%`)}
                      {fromTemplate("reserve", t("reserve"), `${f.reserve} SOL`)}
                      {mode === "beginner" && <p className="mt-2 text-xs text-fg-subtle">{tw("fromTemplate")}</p>}
                    </div>
                  </CardContent>
                </Card>
                {navRow("token", nextBtn("protection"))}
              </>
            )}

            {step === "protection" && (
              <>
                <Card>
                  <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{t("protectionTitle")}</CardTitle><CardDescription>{t("protectionDesc")}</CardDescription></CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-2">
                    {show("startDelayMin") && <Num id="cc-start" label={t("startDelay")} value={f.startDelayMin} onChange={set("startDelayMin")} />}
                    {show("protectionMin") && <Num id="cc-pmin" label={t("protectionMin")} hint={t("protectionMinHint")} value={f.protectionMin} onChange={set("protectionMin")} />}
                    {show("protectionMaxBuy") && <Num id="cc-pmax" label={t("protectionMaxBuy")} hint={t("zeroNoLimit")} value={f.protectionMaxBuy} onChange={set("protectionMaxBuy")} />}
                    {show("maxBuy") && <Num id="cc-maxbuy" label={t("maxBuy")} hint={t("zeroNoLimit")} value={f.maxBuy} onChange={set("maxBuy")} />}
                    {show("maxWalletPct") && <Num id="cc-maxw" label={t("maxWallet")} hint={t("zeroNoLimit")} value={f.maxWalletPct} onChange={set("maxWalletPct")} />}
                    {show("maxSellPct") && <Num id="cc-maxsell" label={tw("maxSell")} hint={tw("maxSellHint")} value={f.maxSellPct} onChange={set("maxSellPct")} />}
                    {mode === "advanced" && (
                      <div className="grid content-start gap-2 text-sm">
                        <label className="flex min-h-10 items-center gap-2"><input type="checkbox" className="size-4" checked={f.noSell} onChange={(e) => set("noSell")(e.target.checked)} /> {t("noSell")}</label>
                        <label className="flex min-h-10 items-center gap-2"><input type="checkbox" className="size-4" checked={f.oneBuyPerSlot} onChange={(e) => set("oneBuyPerSlot")(e.target.checked)} /> {t("oneBuyPerSlot")}</label>
                      </div>
                    )}
                    <div className="sm:col-span-2">
                      {fromTemplate("protectionMaxBuy", t("protectionMaxBuy"), `${f.protectionMaxBuy} SOL`)}
                      {fromTemplate("maxBuy", t("maxBuy"), `${f.maxBuy} SOL`)}
                      {fromTemplate("maxWalletPct", t("maxWallet"), `${f.maxWalletPct}%`)}
                      {fromTemplate("maxSellPct", tw("maxSell"), `${f.maxSellPct}%`)}
                      {mode === "beginner" && <>
                        <div className="flex justify-between gap-3 border-b border-border/60 py-1 text-xs"><span className="text-fg-muted">{t("noSell")}</span><span>{f.noSell ? tw("yes") : tw("no")}</span></div>
                        <div className="flex justify-between gap-3 border-b border-border/60 py-1 text-xs"><span className="text-fg-muted">{t("oneBuyPerSlot")}</span><span>{f.oneBuyPerSlot ? tw("yes") : tw("no")}</span></div>
                        <p className="mt-2 text-xs text-fg-subtle">{tw("fromTemplate")}</p>
                      </>}
                    </div>
                    <p className="text-xs text-fg-subtle sm:col-span-2">{t("protectionLimits")} {tw("onChainVsMonitoring")}</p>
                  </CardContent>
                </Card>
                {navRow("mechanics", nextBtn("liquidity"))}
              </>
            )}

            {step === "liquidity" && (
              <>
                <Card>
                  <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{t("lpTitle")}</CardTitle><CardDescription>{t("lpDesc")}</CardDescription></CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-2">
                    <Field label={t("lpMode")} htmlFor="cc-lp">
                      <Select id="cc-lp" value={f.lpMode} onChange={(e) => set("lpMode")(e.target.value as "burn" | "lock")}><option value="burn">{t("lpBurn")}</option><option value="lock">{t("lpLock")}</option></Select>
                    </Field>
                    {f.lpMode === "lock" && <Num id="cc-days" label={t("lockDays")} hint={t("lockDaysHint")} value={f.lockDays} onChange={set("lockDays")} />}
                    <p className="text-xs text-fg-subtle sm:col-span-2">{tw("migrationTarget")}</p>
                  </CardContent>
                </Card>
                {navRow("protection", nextBtn("review"))}
              </>
            )}

            {step === "review" && (
              <>
                {goodPlan && mi && bal.balance != null ? (
                  <>
                    {goodPlan.err && (
                      <Notice tone="warning">
                        <span data-testid="cc-error">{te(`args.${goodPlan.err}`)}</span>{" "}
                        <button type="button" className="underline" onClick={() => go(STEP_OF_ERROR[goodPlan.err!])}>{tw("fixIn", { step: stepTitle(STEP_OF_ERROR[goodPlan.err]) })}</button>
                      </Notice>
                    )}
                    <Card data-testid="cc-allocation">
                      <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{tw("allocationTitle")}</CardTitle><CardDescription>{tw("allocationDesc")}</CardDescription></CardHeader>
                      <CardContent className="grid gap-1 text-xs">
                        <Row k={tw("supply")} v={fromBaseUnits(mi.supply, dec)} />
                        <Row k={tw("inWallet")} v={`${fromBaseUnits(bal.balance, dec)} · ${pct(bal.balance, mi.supply)}`} />
                        <Row k={t("curveTokens")} v={`${fromBaseUnits(goodPlan.args.curveSupply, dec)} · ${pct(goodPlan.args.curveSupply, mi.supply)}`} />
                        <Row k={t("migrationTokens")} v={`${fromBaseUnits(goodPlan.args.migrationTokens, dec)} · ${pct(goodPlan.args.migrationTokens, mi.supply)}`} />
                        <Row k={t("deposit")} v={fromBaseUnits(goodPlan.deposit, dec)} warn={goodPlan.overBalance} />
                        <Row k={tw("retained")} v={`${fromBaseUnits(goodPlan.retained, dec)} · ${pct(goodPlan.retained, mi.supply)}`} />
                        <Row k={tw("heldElsewhere")} v={`${fromBaseUnits(mi.supply - bal.balance, dec)} · ${pct(mi.supply - bal.balance, mi.supply)}`} />
                        {goodPlan.overBalance && <Notice tone="negative">{t("overBalance")} <button type="button" className="underline" onClick={() => go("mechanics")}>{tw("fixIn", { step: stepTitle("mechanics") })}</button></Notice>}
                      </CardContent>
                    </Card>

                    <Card data-testid="cc-cost">
                      <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{tw("costTitle")}</CardTitle><CardDescription>{tw("costDesc")}</CardDescription></CardHeader>
                      <CardContent className="grid gap-2 text-xs">
                        <Row k={tw("tradeFees")} v={`${t("platform")} ${goodPlan.args.platformFeeBps / 100}% · ${t("creator")} ${goodPlan.args.creatorFeeBps / 100}%`} />
                        {!wallet.publicKey ? <WalletButton /> : costBusy && !currentCost ? <p className="text-fg-muted" role="status">{tw("simulating")}</p> : currentCost?.ok ? (
                          <>
                            <Row k={tw("networkFee")} v={currentCost.feeLamports == null ? tw("unknown") : sol(currentCost.feeLamports)} />
                            <Row k={tw("rent")} v={sol(currentCost.rentLamports)} />
                            <Row k={tw("totalCost")} v={sol(currentCost.totalLamports)} />
                            <p className="flex items-center gap-1.5 text-positive" role="status" data-testid="cc-sim-ok"><CheckCircle2 className="size-3.5" aria-hidden /> {tw("simOk")}</p>
                            <p className="text-fg-subtle">{tw("costNote")}</p>
                          </>
                        ) : currentCost && !currentCost.ok ? (
                          <Notice tone="negative"><span data-testid="cc-sim-failed">{tw("simFailed")}</span><code className="mt-1 block break-all text-[11px]" dir="ltr">{currentCost.detail} {currentCost.logs.join(" · ")}</code></Notice>
                        ) : <p className="text-fg-muted">{tw("simNeeded")}</p>}
                        {wallet.publicKey && <Button variant="outline" size="sm" onClick={simulate} loading={costBusy} disabled={!!goodPlan.err || goodPlan.overBalance || !mintOk} className="justify-self-start" data-testid="cc-simulate">{tw("simulate")}</Button>}
                      </CardContent>
                    </Card>

                    {intel && (
                      <Card data-testid="cc-intel">
                        <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{tw("intelTitle")}</CardTitle><CardDescription>{tw("intelDesc")}</CardDescription></CardHeader>
                        <CardContent className="grid gap-2 text-xs">
                          <ul className="grid gap-2">
                            {intel.findings.map((x) => {
                              const I = levelIcon[x.level];
                              return (
                                <li key={x.id} className="flex items-start gap-2" data-level={x.level} data-finding={x.id}>
                                  <I className={cn("mt-0.5 size-4 shrink-0", levelTone[x.level])} aria-hidden />
                                  <span><span className="sr-only">{tw(`levels.${x.level}`)}: </span>{tw(`findings.${x.id}`, x.values)} <span className="text-fg-subtle">· {tw(`sources.${x.source}`)}</span></span>
                                </li>
                              );
                            })}
                          </ul>
                          {holders === "loading" ? <p className="text-fg-subtle">{tw("holdersLoading")}</p> : intel.unavailable.length > 0 && (
                            <p className="text-fg-subtle">{tw("intelUnavailable", { items: intel.unavailable.map((u) => tw(`unavailable.${u}`)).join(", ") })}</p>
                          )}
                          <p className="text-fg-subtle">{tw("intelChecked", { n: intel.checked })} <Link href="/docs/launch-intelligence" className="underline">{tw("methodology")}</Link></p>
                        </CardContent>
                      </Card>
                    )}
                  </>
                ) : <Notice tone="warning">{t("needMint")}</Notice>}

                <Card>
                  <CardContent className="grid gap-3 p-4 text-xs">
                    <Notice tone="warning" icon={<ShieldAlert className="size-4" />}>{t("risk", { network })} {tw("irreversible")}</Notice>
                    <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} data-testid="cc-accept" /> <span>{t("accept")}</span></label>
                    {!wallet.publicKey ? <WalletButton /> : <Button onClick={create} loading={busy} disabled={!ready} data-testid="cc-submit"><Rocket /> {t("submit")}</Button>}
                    {wallet.publicKey && !ready && accepted && currentCost?.ok !== true && <p className="text-fg-subtle">{tw("simFirst")}</p>}
                    <p className="text-fg-subtle">{t("signNote")}</p>
                  </CardContent>
                </Card>
                {navRow("liquidity")}
              </>
            )}
          </motion.div>
        </AnimatePresence>
        <div><Button variant="ghost" size="sm" onClick={startOver} data-testid="cc-start-over"><RotateCcw /> {tw("startOver")}</Button></div>
      </div>

      <div className="grid content-start gap-5 lg:sticky lg:top-24">
        <Card data-testid="cc-preview">
          <CardHeader className="flex-col gap-1"><CardTitle className="flex items-center gap-2 text-base"><Rocket className="size-4" /> {t("preview")}</CardTitle><CardDescription>{t("previewDesc")}</CardDescription></CardHeader>
          <CardContent className="grid gap-2 text-xs">
            {!plan ? <p className="text-fg-muted">{t("needMint")}</p> : "error" in plan ? <Notice tone="warning">{te(`args.${plan.error}`)}</Notice> : (
              <>
                <Row k={t("startPrice")} v={`${fmtPrice(plan.startPrice)} SOL`} />
                <Row k={t("gradPrice")} v={`${fmtPrice(plan.gradPrice)} SOL`} />
                <Row k={t("curveTokens")} v={fromBaseUnits(plan.args.curveSupply, dec)} />
                <Row k={t("soldAtGrad")} v={fromBaseUnits(plan.sold, dec)} />
                <Row k={t("burnedAtGrad")} v={fromBaseUnits(plan.burned, dec)} />
                <Row k={t("migrationTokens")} v={fromBaseUnits(plan.args.migrationTokens, dec)} />
                <Row k={t("deposit")} v={fromBaseUnits(plan.deposit, dec)} warn={plan.overBalance} />
                <Row k={t("poolSol")} v={sol(plan.poolSol)} />
                <Row k={t("fees")} v={`${t("platform")} ${plan.args.platformFeeBps / 100}% · ${t("creator")} ${plan.args.creatorFeeBps / 100}%`} />
                {plan.overBalance && <Notice tone="negative">{t("overBalance")}</Notice>}
                {plan.err && step !== "review" && <Notice tone="warning">{te(`args.${plan.err}`)}</Notice>}
                <p className="text-fg-subtle">{tw("estimatesNote")}</p>
              </>
            )}
            {cfg.data && !cfg.data.autoMigration && <p className="text-fg-subtle">{t("manualMigration")}</p>}
          </CardContent>
        </Card>
      </div>
    </div>
  );

}

const pct = (part: bigint, whole: bigint) => (whole > 0n ? `${(Number((part * 10_000n) / whole) / 100).toFixed(2)}%` : "—");

function Check({ ok, label }: { ok: boolean; label: string }) {
  return <li className={cn("flex items-center gap-2", ok ? "text-positive" : "text-negative")}>{ok ? <CheckCircle2 className="size-3.5" /> : <XCircle className="size-3.5" />}<span className="text-fg">{label}</span></li>;
}
function Num({ id, label, hint, value, onChange }: { id: string; label: string; hint?: string; value: string; onChange: (v: string) => void }) {
  return <Field label={label} hint={hint} htmlFor={id}><Input id={id} inputMode="decimal" dir="ltr" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, "").slice(0, 16))} data-testid={id} /></Field>;
}
function Row({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return <div className="flex justify-between gap-3 border-b border-border/60 py-1"><span className="text-fg-muted">{k}</span><span className={cn("tabular text-end", warn && "text-negative")} dir="ltr">{v}</span></div>;
}
