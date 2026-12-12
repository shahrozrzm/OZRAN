"use client";
import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { toast } from "sonner";
import { CheckCircle2, Rocket, ShieldAlert, XCircle } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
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
import { cn, formatNumber, fromBaseUnits, toBaseUnits } from "@/lib/utils";
import {
  MAX_FEE_BPS, MIN_MIGRATION_RESERVE, buildCreateCurve, deriveCurve, spotPrice, validateCurveArgs, type CreateCurveArgs,
} from "@/lib/launchpad/curve";
import { fmtPrice, txErrorKey, useNowSec } from "./shared";

type Config = { network: "devnet" | "mainnet"; enabled: boolean; deployed: boolean | null; programId: string; platformTreasury: string | null; platformFeeBps: number; ammConfig: string; autoMigration: boolean };
type MintInfo = { decimals: number; supply: bigint; mintAuthority: string | null; freezeAuthority: string | null; classic: boolean };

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

const sol = (s: string) => { try { return toBaseUnits(s || "0", 9); } catch { return 0n; } };

export function CurveCreate() {
  const t = useTranslations("curves.create");
  const te = useTranslations("curves.errors");
  const locale = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const { network } = useNetwork();
  const { connection } = useConnection();
  const wallet = useWallet();
  const now = useNowSec(5000);
  const cfg = useApi<Config>(`/api/launchpad/curve-config?network=${network}`);
  const { paused } = useEmergency("launchpadNew");
  const [mint, setMint] = useState(params.get("mint") ?? "");
  const info = useMintInfo(mint.trim());
  const bal = useTokenBalance(isValidSolanaAddress(mint.trim()) ? mint.trim() : null);
  const [f, setF] = useState({
    curvePct: "50", graduationSol: "5", virtualSol: "30", sellThrough: "80", reserve: "0.2", creatorFeePct: "0",
    startDelayMin: "0", protectionMin: "5", protectionMaxBuy: "0.5", noSell: false, oneBuyPerSlot: true,
    maxBuy: "0", maxWalletPct: "0", lpMode: "burn" as "burn" | "lock", lockDays: "30",
  });
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);

  const mi = info && info !== "missing" ? info : null;
  const plan = useMemo(() => {
    if (!mi || bal.balance == null || !cfg.data) return null;
    const pct = Math.max(0, Math.min(100, Number(f.curvePct) || 0));
    const curveSupply = (bal.balance * BigInt(Math.round(pct * 100))) / 10_000n;
    const graduationSol = sol(f.graduationSol), virtualSol = sol(f.virtualSol), migrationReserve = sol(f.reserve);
    const sellThroughBps = Math.round(Math.max(1, Math.min(100, Number(f.sellThrough) || 0)) * 100);
    try {
      if (curveSupply === 0n || graduationSol === 0n || virtualSol === 0n) return { error: "zero" as const };
      const d = deriveCurve({ curveSupply, virtualSol, graduationSol, migrationReserve, sellThroughBps });
      const args: CreateCurveArgs = {
        virtualSol, virtualToken: d.virtualToken, curveSupply, migrationTokens: d.migrationTokens, graduationSol, migrationReserve,
        platformFeeBps: cfg.data.platformFeeBps, creatorFeeBps: Math.round(Math.max(0, Number(f.creatorFeePct) || 0) * 100),
        maxBuySol: sol(f.maxBuy), maxSellTokens: 0n,
        maxWalletTokens: Number(f.maxWalletPct) > 0 ? (mi.supply * BigInt(Math.round(Number(f.maxWalletPct) * 100))) / 10_000n : 0n,
        startTs: now + Math.max(0, Math.round(Number(f.startDelayMin) || 0)) * 60,
        protectionSeconds: Math.max(0, Math.round(Number(f.protectionMin) || 0)) * 60, protectionMaxBuySol: sol(f.protectionMaxBuy),
        protectionNoSell: f.noSell, protectionOneBuyPerSlot: f.oneBuyPerSlot,
        lpMode: f.lpMode, lpLockSeconds: f.lpMode === "lock" ? Math.round(Number(f.lockDays) || 0) * 86_400 : 0,
      };
      const err = validateCurveArgs(args, now);
      const deposit = curveSupply + d.migrationTokens;
      const gradVs = virtualSol + graduationSol, gradVt = d.virtualToken - d.soldAtGraduation;
      return {
        args, err, deposit, overBalance: deposit > bal.balance,
        startPrice: spotPrice(virtualSol, d.virtualToken, mi.decimals), gradPrice: spotPrice(gradVs, gradVt, mi.decimals),
        sold: d.soldAtGraduation, burned: curveSupply - d.soldAtGraduation, poolSol: graduationSol - migrationReserve,
      };
    } catch { return { error: "math" as const }; }
  }, [mi, bal.balance, cfg.data, f, now]);

  const mintOk = !!mi && mi.mintAuthority == null && mi.freezeAuthority == null && mi.classic;
  const ready = !!plan && !("error" in plan) && !plan.err && !plan.overBalance && mintOk && accepted && !paused;

  async function create() {
    if (!wallet.publicKey || !plan || "error" in plan || !cfg.data) return;
    setBusy(true);
    try {
      const treasury = new PublicKey(cfg.data.platformTreasury ?? wallet.publicKey.toBase58());
      // Re-stamp the start time at signing so a page left open does not send a stale start.
      const args = { ...plan.args, startTs: Math.floor(Date.now() / 1000) + Math.max(0, Math.round(Number(f.startDelayMin) || 0)) * 60 };
      const { curve, ixs } = buildCreateCurve({ creator: wallet.publicKey, mint: new PublicKey(mint.trim()), platformTreasury: treasury, network: cfg.data.network, ammConfig: new PublicKey(cfg.data.ammConfig), args });
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, ixs);
      await confirmOrThrow(connection, signature, lastValidBlockHeight);
      await api(`/api/launchpad/curves/${curve.toBase58()}/sync`, { method: "POST", json: { network, signature } }).catch(() => {});
      toast.success(t("created"));
      router.push(`/app/launchpad/curves/${curve.toBase58()}`);
    } catch (e) {
      toast.error(te(txErrorKey(e instanceof Error ? e.message : String(e))));
    } finally { setBusy(false); }
  }

  if (cfg.loading && !cfg.data) return <Skeleton className="h-96" />;
  if (cfg.data && !cfg.data.enabled) return <Notice tone="warning" icon={<ShieldAlert />} title={t("mainnetOffTitle")}>{t("mainnetOff")}</Notice>;
  if (cfg.data && cfg.data.deployed === false) return <Notice tone="signal" title={t("notDeployedTitle")}>{t("notDeployed", { network })}</Notice>;
  const dec = mi?.decimals ?? 0;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]" data-testid="curve-create">
      <div className="grid gap-5">
        <EmergencyNotice s="launchpadNew" />
        {cfg.data?.deployed === null && <Notice tone="warning" title={t("statusUnknownTitle")}>{t("statusUnknown")}</Notice>}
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
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{t("curveTitle")}</CardTitle><CardDescription>{t("curveDesc")}</CardDescription></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Num id="cc-pct" label={t("curvePct")} hint={t("curvePctHint")} value={f.curvePct} onChange={set("curvePct")} />
            <Num id="cc-grad" label={t("graduationSol")} hint={t("graduationHint")} value={f.graduationSol} onChange={set("graduationSol")} />
            <Num id="cc-vs" label={t("virtualSol")} hint={t("virtualSolHint")} value={f.virtualSol} onChange={set("virtualSol")} />
            <Num id="cc-sell" label={t("sellThrough")} hint={t("sellThroughHint")} value={f.sellThrough} onChange={set("sellThrough")} />
            <Num id="cc-res" label={t("reserve")} hint={t("reserveHint", { min: Number(MIN_MIGRATION_RESERVE) / 1e9 })} value={f.reserve} onChange={set("reserve")} />
            <Num id="cc-cfee" label={t("creatorFee")} hint={t("creatorFeeHint", { max: MAX_FEE_BPS / 100 })} value={f.creatorFeePct} onChange={set("creatorFeePct")} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{t("protectionTitle")}</CardTitle><CardDescription>{t("protectionDesc")}</CardDescription></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Num id="cc-start" label={t("startDelay")} value={f.startDelayMin} onChange={set("startDelayMin")} />
            <Num id="cc-pmin" label={t("protectionMin")} hint={t("protectionMinHint")} value={f.protectionMin} onChange={set("protectionMin")} />
            <Num id="cc-pmax" label={t("protectionMaxBuy")} hint={t("zeroNoLimit")} value={f.protectionMaxBuy} onChange={set("protectionMaxBuy")} />
            <Num id="cc-maxbuy" label={t("maxBuy")} hint={t("zeroNoLimit")} value={f.maxBuy} onChange={set("maxBuy")} />
            <Num id="cc-maxw" label={t("maxWallet")} hint={t("zeroNoLimit")} value={f.maxWalletPct} onChange={set("maxWalletPct")} />
            <div className="grid content-start gap-2 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.noSell} onChange={(e) => set("noSell")(e.target.checked)} /> {t("noSell")}</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.oneBuyPerSlot} onChange={(e) => set("oneBuyPerSlot")(e.target.checked)} /> {t("oneBuyPerSlot")}</label>
            </div>
            <p className="text-xs text-fg-subtle sm:col-span-2">{t("protectionLimits")}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{t("lpTitle")}</CardTitle><CardDescription>{t("lpDesc")}</CardDescription></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <Field label={t("lpMode")} htmlFor="cc-lp">
              <Select id="cc-lp" value={f.lpMode} onChange={(e) => set("lpMode")(e.target.value as "burn" | "lock")}><option value="burn">{t("lpBurn")}</option><option value="lock">{t("lpLock")}</option></Select>
            </Field>
            {f.lpMode === "lock" && <Num id="cc-days" label={t("lockDays")} hint={t("lockDaysHint")} value={f.lockDays} onChange={set("lockDays")} />}
          </CardContent>
        </Card>
      </div>

      <div className="grid content-start gap-5">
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
                <Row k={t("poolSol")} v={`${formatNumber(Number(plan.poolSol) / 1e9, locale, { maxFrac: 4 })} SOL`} />
                <Row k={t("fees")} v={`${t("platform")} ${plan.args.platformFeeBps / 100}% · ${t("creator")} ${plan.args.creatorFeeBps / 100}%`} />
                {plan.overBalance && <Notice tone="negative">{t("overBalance")}</Notice>}
                {plan.err && <Notice tone="warning"><span data-testid="cc-error">{te(`args.${plan.err}`)}</span></Notice>}
              </>
            )}
            {cfg.data && !cfg.data.autoMigration && <p className="text-fg-subtle">{t("manualMigration")}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="grid gap-3 p-4 text-xs">
            <Notice tone="warning" icon={<ShieldAlert className="size-4" />}>{t("risk", { network })}</Notice>
            <label className="flex items-start gap-2"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} data-testid="cc-accept" /> <span>{t("accept")}</span></label>
            {!wallet.publicKey ? <WalletButton /> : <Button onClick={create} loading={busy} disabled={!ready} data-testid="cc-submit"><Rocket /> {t("submit")}</Button>}
            <p className="text-fg-subtle">{t("signNote")}</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  return <li className={cn("flex items-center gap-2", ok ? "text-positive" : "text-negative")}>{ok ? <CheckCircle2 className="size-3.5" /> : <XCircle className="size-3.5" />}<span className="text-fg">{label}</span></li>;
}
function Num({ id, label, hint, value, onChange }: { id: string; label: string; hint?: string; value: string; onChange: (v: string) => void }) {
  return <Field label={label} hint={hint} htmlFor={id}><Input id={id} inputMode="decimal" dir="ltr" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, "").slice(0, 16))} data-testid={id} /></Field>;
}
function Row({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return <div className="flex justify-between gap-3 border-b border-border/60 py-1"><span className="text-fg-muted">{k}</span><span className={cn("tabular", warn && "text-negative")} dir="ltr">{v}</span></div>;
}
