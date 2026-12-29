"use client";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { SaleOnOtherNetwork } from "@/components/shell/network-notices";
import { useNetwork } from "@/components/providers/network-provider";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { Ban, Brush, Coins, Flag, Gift, Layers, Pause, Play, Rocket, ShieldAlert, Trash2, Undo2, Wallet as WalletIcon } from "lucide-react";
import { useTxText } from "@/components/shell/use-tx-text";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Address, ErrorState, Notice, Skeleton, Stat } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { EmergencyNotice, useEmergency } from "@/components/shell/use-emergency";
import { useLinkedWallet } from "@/components/shell/use-linked-wallet";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { deviceStore } from "@/lib/client/device-store";
import { SigningNotes } from "@/components/shell/signing-notes";
import { sendWithWallet, waitForConfirmation } from "@/lib/client/send-tx";
import { TX_UNCONFIRMED } from "@/lib/client/tx-errors";
import { notRateLimited, readWithRetry } from "@/lib/client/read-retry";
import { explorerUrl } from "@/lib/solana/constants";
import { cn, formatNumber, fromBaseUnits, toBaseUnits } from "@/lib/utils";
import {
  buildCancel, buildClaim, buildCloseContribution, buildContribute, buildFinalize, buildInitializeSale, buildReclaimDeposit, buildRefund,
  buildSetPaused, buildSweep, canCancel, canFinalize, canRefund, contributionPda, quoteVaultPda, salePhase, sweepable, tokenVaultPda,
  decodeContribution, tokensFor, validateParams, vested,
  type ContributionState, type SalePhase, type SaleState,
} from "@/lib/launchpad/program";
import { useMint } from "./curves/use-mint";
import type { ProjectView } from "./types";

type SaleJson = Record<string, string | number | boolean | null> & { phase: SalePhase };
type SaleRes = { programId: string; network: "devnet" | "mainnet"; enabled: boolean; deployed: boolean | null; sale: SaleJson | null; now: number };
const SOL = 9;

/** Rebuild typed sale state from the API's JSON (bigints arrive as strings). */
function fromJson(j: SaleJson): SaleState {
  const k = (x: unknown) => new PublicKey(String(x));
  const b = (x: unknown) => BigInt(String(x));
  return {
    address: k(j.address), creator: k(j.creator), saleId: b(j.saleId), tokenMint: k(j.tokenMint), quoteMint: k(j.quoteMint), treasury: k(j.treasury),
    rateNum: b(j.rateNum), rateDen: b(j.rateDen), softCap: b(j.softCap), hardCap: b(j.hardCap), minContribution: b(j.minContribution), maxPerWallet: b(j.maxPerWallet),
    startTs: Number(j.startTs), endTs: Number(j.endTs), tgeBps: Number(j.tgeBps), cliffSeconds: Number(j.cliffSeconds), vestingSeconds: Number(j.vestingSeconds),
    tokensDeposited: b(j.tokensDeposited), totalRaised: b(j.totalRaised), contributors: Number(j.contributors), finalized: !!j.finalized, finalizedTs: Number(j.finalizedTs),
    cancelled: !!j.cancelled, depositReclaimed: !!j.depositReclaimed,
    guardian: j.guardian ? k(j.guardian) : null, paused: !!j.paused,
    totalEntitled: b(j.totalEntitled ?? 0), totalClaimed: b(j.totalClaimed ?? 0), totalRefunded: b(j.totalRefunded ?? 0),
  };
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => { const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), ms); return () => clearInterval(id); }, [ms]);
  return now;
}


function errKey(m: string) {
  if (/reject/i.test(m)) return "rejected";
  if (m === "INSUFFICIENT_FUNDS") return "insufficient";
  return null;
}

export function OnchainSale({ project, isOwner, tokenDecimals }: { project: ProjectView; isOwner: boolean; tokenDecimals: number | null }) {
  const t = useTranslations("launchpad.sale");
  const { network } = useNetwork();
  const { data, error, loading, refresh } = useApi<SaleRes>(`/api/projects/${project.id}/sale`, { refreshMs: 20_000 });
  if (loading && !data) return <Skeleton className="h-56" />;
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return null;
  if (!data.enabled) return <Notice tone="warning" icon={<ShieldAlert />} title={t("mainnetOffTitle")}>{t("mainnetOff")}</Notice>;
  // Everything below reads and signs on the network of the site: on another one, a contribution and its refund would look missing.
  if (data.network !== network && (data.sale || isOwner)) return <SaleOnOtherNetwork network={data.network} />;
  const risk = <Notice tone="warning" icon={<ShieldAlert />} title={t("riskTitle")}>{t("risk", { network: data.network })}</Notice>;
  if (data.sale) return <>{risk}<SaleCard json={data.sale} network={data.network} symbol={project.tokenSymbol} decimals={tokenDecimals} onChanged={refresh} /></>;
  if (data.deployed === null) return <Notice tone="warning" title={t("statusUnknownTitle")}>{t("statusUnknown")}</Notice>;
  if (!data.deployed) return <Notice tone="signal" title={t("notDeployedTitle")}>{t("notDeployed", { network: data.network })} <span className="font-mono text-xs" dir="ltr">{data.programId}</span></Notice>;
  if (isOwner && project.status === "APPROVED" && project.tokenMint && tokenDecimals != null)
    return <>{risk}<CreateSale project={project} decimals={tokenDecimals} network={data.network} onDone={refresh} /></>;
  return <Notice tone="signal" title={t("noneTitle")}>{isOwner ? t(project.tokenMint ? "ownerNeedsApproval" : "ownerNeedsMint") : t("none")}</Notice>;
}

function SaleCard({ json, network, symbol, decimals, onChanged }: { json: SaleJson; network: "devnet" | "mainnet"; symbol: string; decimals: number | null; onChanged: () => void }) {
  const t = useTranslations("launchpad.sale");
  const txText = useTxText();
  const locale = useLocale();
  const { connection } = useConnection();
  const wallet = useWallet();
  const confirm = useConfirm();
  const now = useNow();
  const s = fromJson(json);
  const phase = salePhase(s, now);
  // Asked from the chain when the page does not know them. Unknown, an amount reads "—" and never as base units.
  const dec = useMint(decimals == null ? String(json.tokenMint) : null).info?.decimals ?? decimals;
  const [mine, setMine] = useState<ContributionState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const contribPaused = useEmergency("launchpadContribute").paused;
  const [mineFailed, setMineFailed] = useState(false);
  const [mineTries, setMineTries] = useState(0);
  const [vaults, setVaults] = useState<{ tokens: bigint; quote: bigint } | null>(null);
  // Whose contribution is shown; every button below signs, so it needs the wallet connected here.
  const { key: me, canSign } = useMyWallet();
  const sol = (x: bigint) => formatNumber(Number(fromBaseUnits(x, SOL)), locale, { maxFrac: 4 });
  const tok = (x: bigint) => dec == null ? "—" : formatNumber(Number(fromBaseUnits(x, dec)), locale, { compact: x > 10n ** BigInt(dec + 6), maxFrac: 2 });

  useEffect(() => {
    let off = false;
    if (!me) { Promise.resolve().then(() => { if (!off) setMine(null); }); return () => { off = true; }; }
    // A read that fails must not look like "you did not take part": the claim and refund buttons depend on it (BUG-055).
    void readWithRetry(() => connection.getAccountInfo(contributionPda(s.address, me), "confirmed"), { stopped: () => off, retryable: notRateLimited }).then((r) => {
      if (off) return;
      setMineFailed(!r.ok);
      const c = r.ok && r.value ? decodeContribution(r.value.data) : null;
      setMine((last) => (r.ok ? c : last?.contributor.equals(me) ? last : null));
    });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch when the sale's raised total changes (after any action)
  }, [me?.toBase58(), json.totalRaised, json.finalized, json.cancelled, connection, mineTries]);

  // Vault balances, only to offer "sweep surplus" when there is any. The program recomputes everything itself.
  const settled = s.finalized || phase === "failed" || phase === "cancelled";
  useEffect(() => {
    let off = false;
    if (!settled) return () => { off = true; };
    Promise.all([tokenVaultPda(s.address), quoteVaultPda(s.address)].map((a) => connection.getTokenAccountBalance(a, "confirmed").then((r) => BigInt(r.value.amount)).catch(() => 0n)))
      .then(([tokens, quote]) => { if (!off) setVaults({ tokens, quote }); });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch after any action that moves vault funds
  }, [settled, json.totalClaimed, json.totalRefunded, json.depositReclaimed, busy, connection]);

  const pct = s.hardCap > 0n ? Number((s.totalRaised * 10_000n) / s.hardCap) / 100 : 0;
  const softPct = s.hardCap > 0n ? Number((s.softCap * 10_000n) / s.hardCap) / 100 : 0;
  const entitlement = mine ? tokensFor(mine.amount, s.rateNum, s.rateDen) : 0n;
  const unlocked = mine && s.finalized ? vested(entitlement, s.tgeBps, s.finalizedTs, s.cliffSeconds, s.vestingSeconds, now) : 0n;
  const claimable = mine ? unlocked - mine.claimed : 0n;
  const isCreator = !!me && me.equals(s.creator);
  const isGuardian = !!me && !!s.guardian && me.equals(s.guardian);
  const surplus = vaults ? sweepable(s, vaults.tokens, vaults.quote, now) : null;
  const canSweep = !!surplus && (surplus.tokens > 0n || surplus.quote > 0n);
  const canClose = !!mine && (mine.refunded || (s.finalized && mine.claimed >= entitlement));
  const perSol = tokensFor(10n ** BigInt(SOL), s.rateNum, s.rateDen);
  const left = (secs: number) => {
    const d = Math.floor(secs / 86_400), h = Math.floor((secs % 86_400) / 3600), mnt = Math.floor((secs % 3600) / 60);
    return d ? t("dhm", { d, h, m: mnt }) : t("hm", { h, m: mnt, s: secs % 60 });
  };

  let lamports: bigint | null = null;
  try { lamports = amount ? toBaseUnits(amount, SOL) : null; } catch { lamports = null; }
  const room = s.hardCap - s.totalRaised;
  const walletRoom = s.maxPerWallet - (mine?.amount ?? 0n);
  const amountErr = lamports == null ? null : lamports <= 0n ? "min" : lamports > room ? "room" : lamports > walletRoom ? "wallet" : lamports < s.minContribution && lamports !== room ? "min" : null;

  async function run(kind: string, ixs: Parameters<typeof sendWithWallet>[2]) {
    setBusy(kind);
    try {
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, ixs);
      // A timeout means "still pending"; an on-chain failure or expiry throws and is shown as an error, never as success.
      const ok = await waitForConfirmation(connection, signature, lastValidBlockHeight);
      (ok ? toast.success : toast.warning)(t(ok ? `done.${kind}` : "pending"), { action: { label: t("view"), onClick: () => window.open(explorerUrl("tx", signature, network), "_blank", "noopener") } });
      setConfirmOpen(false);
      setAmount("");
      onChanged();
    } catch (e) {
      const m = (e as Error).message;
      const k = errKey(m);
      toast.error(k ? t(`err.${k}`) : txText(m));
    } finally { setBusy(null); }
  }

  const PHASE_TONE: Record<SalePhase, "neutral" | "signal" | "positive" | "negative" | "warning"> = { upcoming: "signal", live: "positive", soldOut: "positive", succeeded: "positive", failed: "negative", cancelled: "warning", finalized: "neutral" };

  return (
    <Card data-testid="onchain-sale">
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">{t("title")} <Badge tone={PHASE_TONE[phase]}>{t(`phase.${phase}`)}</Badge>{s.paused && <Badge tone="warning" data-testid="sale-paused">{t("pausedBadge")}</Badge>}</CardTitle>
          <CardDescription className="mt-1">{t("price", { n: tok(perSol), symbol })}</CardDescription>
        </div>
        <Address value={s.address.toBase58()} href={explorerUrl("address", s.address.toBase58(), network)} />
      </CardHeader>
      <CardContent className="space-y-5">
        <div>
          <div className="mb-2 flex items-end justify-between gap-3">
            <p className="font-display text-2xl font-semibold tabular" dir="ltr">{sol(s.totalRaised)} <span className="text-sm text-fg-muted">/ {sol(s.hardCap)} SOL</span></p>
            <p className="text-sm tabular text-fg-muted">{pct.toFixed(1)}%</p>
          </div>
          <div className="relative h-2.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("raised")}>
            <div className="h-full rounded-full bg-metal transition-[width] duration-700" style={{ width: `${Math.min(pct, 100)}%` }} />
            {s.softCap > 0n && <span className="absolute inset-y-0 w-0.5 bg-fg/70" style={{ insetInlineStart: `${softPct}%` }} title={t("softCap")} />}
          </div>
          <p className="mt-1.5 text-xs text-fg-subtle">{t("softCapAt", { v: sol(s.softCap) })}</p>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label={t("contributors")} value={formatNumber(s.contributors, locale)} />
          <Stat label={t("limits")} value={<span className="text-base" dir="ltr">{sol(s.minContribution)}–{sol(s.maxPerWallet)} SOL</span>} />
          <Stat label={phase === "upcoming" ? t("startsIn") : t("endsIn")} value={<span className="text-base">{phase === "upcoming" ? left(s.startTs - now) : phase === "live" ? left(s.endTs - now) : "—"}</span>} />
          <Stat label={t("vesting")} value={<span className="text-base">{t("vestingShort", { tge: s.tgeBps / 100, cliff: Math.round(s.cliffSeconds / 86_400), days: Math.round(s.vestingSeconds / 86_400) })}</span>} />
        </div>

        {!me ? (
          <div className="rounded-2xl border border-border p-4"><p className="mb-3 text-sm text-fg-muted">{t("connectToJoin")}</p><WalletButton /></div>
        ) : (
          <div className="space-y-4 rounded-2xl border border-border p-4">
            {me && mineFailed && <div data-testid="sale-mine-failed"><ErrorState message={t("mineFailed")} onRetry={() => setMineTries((n) => n + 1)} /></div>}
            {mine && mine.amount > 0n && (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <Stat label={t("yourContribution")} value={<span className="text-base tabular" dir="ltr">{sol(mine.amount)} SOL</span>} />
                <Stat label={t("yourTokens", { symbol })} value={<span className="text-base tabular">{tok(entitlement)}</span>} />
                {s.finalized && <Stat label={t("claimable")} value={<span className="text-base tabular">{tok(claimable > 0n ? claimable : 0n)}</span>} sub={<span className="text-fg-subtle">{t("claimed", { v: tok(mine.claimed) })}</span>} />}
                {mine.refunded && <Badge tone="neutral">{t("refunded")}</Badge>}
              </div>
            )}

            {!canSign ? <div data-testid="sale-connect"><p className="mb-3 text-sm text-fg-muted">{t("connectToJoin")}</p><WalletButton /></div> : <>
            {phase === "live" && s.paused && <Notice tone="warning" title={t("pausedTitle")}>{t("pausedDesc")}</Notice>}
            {phase === "live" && !s.paused && <EmergencyNotice s="launchpadContribute" />}
            {phase === "live" && !s.paused && (
              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <Field label={t("amount")} htmlFor="sale-amt" hint={amountErr ? undefined : lamports ? t("youGet", { n: tok(tokensFor(lamports, s.rateNum, s.rateDen)), symbol }) : t("amountHint", { min: sol(s.minContribution), max: sol(walletRoom > 0n ? walletRoom : 0n) })} error={amountErr ? t(`amountErr.${amountErr}`) : undefined}>
                  <Input id="sale-amt" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} inputMode="decimal" placeholder="0.5" dir="ltr" data-testid="sale-amount" />
                </Field>
                <Button variant="metal" disabled={!lamports || !!amountErr || contribPaused} onClick={() => setConfirmOpen(true)}><Coins /> {t("contribute")}</Button>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {canFinalize(phase) && <Button loading={busy === "finalize"} onClick={() => run("finalize", buildFinalize({ payer: me, sale: s }))}><Flag /> {t("finalize")}</Button>}
              {s.finalized && claimable > 0n && <Button variant="metal" loading={busy === "claim"} onClick={() => run("claim", buildClaim({ contributor: me, sale: s }))}><Gift /> {t("claim")}</Button>}
              {canRefund(phase) && mine && mine.amount > 0n && !mine.refunded && <Button loading={busy === "refund"} onClick={() => run("refund", buildRefund({ contributor: me, sale: s }))}><Undo2 /> {t("refund")}</Button>}
              {isGuardian && !s.finalized && !s.cancelled && (
                <Button variant="secondary" loading={busy === (s.paused ? "resume" : "pause")} onClick={() => run(s.paused ? "resume" : "pause", buildSetPaused({ guardian: me, sale: s.address, paused: !s.paused }))} data-testid="sale-pause">
                  {s.paused ? <><Play /> {t("resume")}</> : <><Pause /> {t("pause")}</>}
                </Button>
              )}
              {isCreator && canCancel(s, now) && (
                <Button variant="ghost" className="text-negative" loading={busy === "cancel"} onClick={async () => { if (await confirm({ text: t("cancelConfirm"), action: t("cancel"), danger: true })) void run("cancel", buildCancel({ creator: me, sale: s.address })); }}><Ban /> {t("cancel")}</Button>
              )}
              {isCreator && s.finalized && <Button asChild variant="secondary"><Link href={`/app/trade?mint=${s.tokenMint.toBase58()}&network=${network}`} data-testid="sale-create-pool"><Layers /> {t("createPool")}</Link></Button>}
              {isCreator && canRefund(phase) && !s.depositReclaimed && <Button variant="secondary" loading={busy === "reclaim"} onClick={() => run("reclaim", buildReclaimDeposit({ creator: me, sale: s }))}><WalletIcon /> {t("reclaim")}</Button>}
              {canSweep && (isCreator || me.equals(s.treasury)) && <Button variant="ghost" loading={busy === "sweep"} onClick={() => run("sweep", buildSweep({ payer: me, sale: s }))} data-testid="sale-sweep"><Brush /> {t("sweep")}</Button>}
              {canClose && <Button variant="ghost" loading={busy === "close"} onClick={() => run("close", buildCloseContribution({ contributor: me, sale: s.address }))} data-testid="sale-close"><Trash2 /> {t("closeRecord")}</Button>}
            </div>
            {isCreator && !s.finalized && !s.cancelled && now < s.endTs && !canCancel(s, now) && <p className="text-xs text-fg-subtle">{t("cancelLocked")}</p>}
            {canSweep && (isCreator || me.equals(s.treasury)) && <p className="text-xs text-fg-subtle">{t("sweepNote")}</p>}
            {canClose && <p className="text-xs text-fg-subtle">{t("closeNote")}</p>}
            {canFinalize(phase) && <p className="text-xs text-fg-subtle">{t("finalizeNote")}</p>}
            {isCreator && s.finalized && <p className="text-xs text-fg-subtle">{t("createPoolNote")}</p>}
            </>}
          </div>
        )}
      </CardContent>

      <Dialog open={confirmOpen} onOpenChange={(o) => !busy && setConfirmOpen(o)}>
        <DialogContent title={t("confirmTitle")} description={t("confirmDesc")}>
          {lamports != null && (
            <dl className="grid gap-2 rounded-2xl border border-border p-4 text-sm">
              <div className="flex justify-between"><dt className="text-fg-muted">{t("youPay")}</dt><dd className="tabular" dir="ltr">{sol(lamports)} SOL</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("youReceive")}</dt><dd className="tabular">{tok(tokensFor(lamports, s.rateNum, s.rateDen))} {symbol}</dd></div>
              <div className="flex justify-between"><dt className="text-fg-muted">{t("escrow")}</dt><dd className="text-end text-xs text-fg-subtle">{t("escrowDesc")}</dd></div>
            </dl>
          )}
          <Notice tone="warning" className="mt-4">{t("confirmRisk")}</Notice>
          <SigningNotes network={network} className="mt-3" />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmOpen(false)} disabled={!!busy}>{t("back")}</Button>
            <Button variant="metal" loading={busy === "contribute"} onClick={() => me && lamports && run("contribute", buildContribute({ contributor: me, sale: s.address, lamports }))} data-testid="sale-confirm">{t("approveInWallet")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function gcd(a: bigint, b: bigint): bigint { while (b) [a, b] = [b, a % b]; return a; }
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** A sale that this browser created on the chain and that the project does not show yet. */
type MadeSale = { sale: string; lastValidBlockHeight: number };
const madeKey = (p: ProjectView) => `ozran.sale.${p.id}.${p.tokenMint}`;
function readMade(p: ProjectView): MadeSale | null {
  try {
    const m = JSON.parse(deviceStore.getItem(madeKey(p)) ?? "null") as MadeSale | null;
    return m && typeof m.sale === "string" && typeof m.lastValidBlockHeight === "number" ? m : null;
  } catch { return null; }
}

function CreateSale({ project, decimals, network, onDone }: { project: ProjectView; decimals: number; network: "devnet" | "mainnet"; onDone: () => void }) {
  const t = useTranslations("launchpad.sale");
  const txText = useTxText();
  const { connection } = useConnection();
  const wallet = useWallet();
  const { ensureLinked } = useLinkedWallet();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // Creating it again would lock the tokens of a second sale, so only attaching is offered then (BUG-101).
  const [made, setMade] = useState(() => readMade(project));
  const keepMade = (m: MadeSale | null) => { setMade(m); if (m) deviceStore.setItem(madeKey(project), JSON.stringify(m)); else deviceStore.removeItem(madeKey(project)); };
  const [f, setF] = useState(() => ({
    price: "", softCap: "", hardCap: "", min: "0.1", max: "", tge: "100", cliff: "0", vesting: "0", treasury: "", guardian: "",
    start: localInput(new Date(Date.now() + 10 * 60_000)), end: localInput(new Date(Date.now() + 3 * 86_400_000)),
  }));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value.replace(",", ".") });
  const me = wallet.publicKey;
  const now = useNow(30_000);

  /** Converts the form into program parameters. Price is "tokens per 1 SOL" with up to 6 decimals. */
  function params() {
    const p = toBaseUnits(f.price || "0", 6); // price × 1e6
    let num = p * 10n ** BigInt(decimals);
    let den = 10n ** BigInt(SOL) * 1_000_000n;
    const g = gcd(num, den) || 1n;
    num /= g; den /= g;
    const MAX = 0xffff_ffff_ffff_ffffn;
    if (num > MAX || den > MAX) throw new Error(t("err.priceRange"));
    return {
      rateNum: num, rateDen: den,
      softCap: toBaseUnits(f.softCap || "0", SOL), hardCap: toBaseUnits(f.hardCap || "0", SOL),
      minContribution: toBaseUnits(f.min || "0", SOL), maxPerWallet: toBaseUnits(f.max || f.hardCap || "0", SOL),
      startTs: Math.floor(new Date(f.start).getTime() / 1000), endTs: Math.floor(new Date(f.end).getTime() / 1000),
      tgeBps: Math.round(Number(f.tge) * 100), cliffSeconds: Math.round(Number(f.cliff) * 86_400), vestingSeconds: Math.round(Number(f.vesting) * 86_400),
    };
  }
  let preview: { deposit: bigint; err: string | null } = { deposit: 0n, err: null };
  try {
    const p = params();
    preview = { deposit: tokensFor(p.hardCap, p.rateNum, p.rateDen), err: validateParams(p, now) };
  } catch (e) { preview = { deposit: 0n, err: (e as Error).message === t("err.priceRange") ? "priceRange" : "price" }; }
  let guardianKey: PublicKey | null = null;
  if (f.guardian.trim()) {
    try { guardianKey = new PublicKey(f.guardian.trim()); } catch { if (!preview.err) preview = { ...preview, err: "guardian" }; }
  }

  let treasuryKey: PublicKey | null = null;
  if (f.treasury.trim()) {
    try { treasuryKey = new PublicKey(f.treasury.trim()); } catch { if (!preview.err) preview = { ...preview, err: "treasury" }; }
  }

  function say(e: unknown) {
    const m = (e as Error).message;
    const k = errKey(m);
    toast.error(k ? t(`err.${k}`) : txText(m));
  }

  /** The sale is on the chain: show it on the project. */
  async function attach(sale: string) {
    for (let i = 0; ; i++) {
      try { await api(`/api/projects/${project.id}/sale`, { method: "POST", json: { saleAccount: sale } }); break; }
      catch (e) { if (i === 5) { toast.error((e as Error).message); return; } await new Promise((r) => setTimeout(r, 4000)); }
    }
    keepMade(null);
    toast.success(t("done.created"));
    setOpen(false);
    onDone();
  }

  async function attachMade(m: MadeSale) {
    setBusy(true);
    try {
      if (!(await connection.getAccountInfo(new PublicKey(m.sale), "confirmed"))) {
        if ((await connection.getBlockHeight("confirmed")) <= m.lastValidBlockHeight) throw new Error(TX_UNCONFIRMED);
        keepMade(null); // it never reached the chain and no longer can
        throw new Error("TX_EXPIRED");
      }
      await attach(m.sale);
    } catch (e) { say(e); } finally { setBusy(false); }
  }

  async function create() {
    if (!me || !project.tokenMint || made) return;
    setBusy(true);
    try {
      await ensureLinked();
      const mint = new PublicKey(project.tokenMint);
      const info = await connection.getParsedAccountInfo(mint);
      if (!info.value || !info.value.owner.equals(TOKEN_PROGRAM_ID)) throw new Error(t("err.token2022"));
      const parsed = (info.value.data as { parsed?: { info?: { freezeAuthority?: string | null } } }).parsed;
      if (parsed?.info?.freezeAuthority) throw new Error(t("err.freeze"));
      const bal = await connection.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, me)).catch(() => null);
      if (!bal || BigInt(bal.value.amount) < preview.deposit) throw new Error(t("err.deposit", { n: fromBaseUnits(preview.deposit, decimals), symbol: project.tokenSymbol }));
      const treasury = treasuryKey ?? me;
      const rand = crypto.getRandomValues(new Uint8Array(8));
      const saleId = new DataView(rand.buffer).getBigUint64(0, true);
      const { sale, ixs } = buildInitializeSale({ creator: me, tokenMint: mint, treasury, saleId, params: params(), guardian: guardianKey });
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, ixs);
      keepMade({ sale: sale.toBase58(), lastValidBlockHeight });
      // If the sale transaction failed on-chain there is nothing to attach: stop here with the real reason.
      try { await waitForConfirmation(connection, signature, lastValidBlockHeight, 120_000); } catch (e) { keepMade(null); throw e; }
      setOpen(false);
      await attach(sale.toBase58());
    } catch (e) { say(e); } finally { setBusy(false); }
  }

  return (
    <Card>
      <CardHeader><div><CardTitle>{t("createTitle")}</CardTitle><CardDescription className="mt-1">{t("createDesc", { network })}</CardDescription></div></CardHeader>
      <CardContent>
        {made && !open ? (
          <div className="grid gap-3" data-testid="sale-attach">
            <Notice tone="warning">{busy ? t("attaching") : t("err.attachLater", { address: made.sale })}</Notice>
            <Button variant="metal" className="justify-self-start" loading={busy} onClick={() => void attachMade(made)}><Rocket /> {t("attach")}</Button>
          </div>
        ) : me ? <Button variant="metal" onClick={() => setOpen(true)} data-testid="create-sale"><Rocket /> {t("create")}</Button> : <WalletButton />}
      </CardContent>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent title={t("createTitle")} description={t("createFormDesc")} className="max-w-2xl">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("f.price", { symbol: project.tokenSymbol })} htmlFor="cs-price" className="sm:col-span-2"><Input id="cs-price" value={f.price} onChange={set("price")} inputMode="decimal" placeholder="10000" dir="ltr" /></Field>
            <Field label={t("f.softCap")} htmlFor="cs-soft"><Input id="cs-soft" value={f.softCap} onChange={set("softCap")} inputMode="decimal" placeholder="5" dir="ltr" /></Field>
            <Field label={t("f.hardCap")} htmlFor="cs-hard"><Input id="cs-hard" value={f.hardCap} onChange={set("hardCap")} inputMode="decimal" placeholder="20" dir="ltr" /></Field>
            <Field label={t("f.min")} htmlFor="cs-min"><Input id="cs-min" value={f.min} onChange={set("min")} inputMode="decimal" dir="ltr" /></Field>
            <Field label={t("f.max")} htmlFor="cs-max" hint={t("f.maxHint")}><Input id="cs-max" value={f.max} onChange={set("max")} inputMode="decimal" placeholder={f.hardCap || "2"} dir="ltr" /></Field>
            <Field label={t("f.start")} htmlFor="cs-start"><Input id="cs-start" type="datetime-local" value={f.start} onChange={set("start")} /></Field>
            <Field label={t("f.end")} htmlFor="cs-end" hint={t("f.endHint")}><Input id="cs-end" type="datetime-local" value={f.end} onChange={set("end")} /></Field>
            <Field label={t("f.tge")} htmlFor="cs-tge"><Input id="cs-tge" value={f.tge} onChange={set("tge")} inputMode="decimal" dir="ltr" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("f.cliff")} htmlFor="cs-cliff"><Input id="cs-cliff" value={f.cliff} onChange={set("cliff")} inputMode="numeric" dir="ltr" /></Field>
              <Field label={t("f.vesting")} htmlFor="cs-vest"><Input id="cs-vest" value={f.vesting} onChange={set("vesting")} inputMode="numeric" dir="ltr" /></Field>
            </div>
            <Field label={t("f.treasury")} htmlFor="cs-tr" hint={t("f.treasuryHint")} className="sm:col-span-2"><Input id="cs-tr" value={f.treasury} onChange={set("treasury")} placeholder={me?.toBase58()} className="font-mono text-xs" dir="ltr" /></Field>
            <Field label={t("f.guardian")} htmlFor="cs-guard" hint={t("f.guardianHint")} className="sm:col-span-2"><Input id="cs-guard" value={f.guardian} onChange={set("guardian")} placeholder={t("f.guardianPlaceholder")} className="font-mono text-xs" dir="ltr" data-testid="sale-guardian" /></Field>
          </div>
          <div className={cn("mt-4 rounded-2xl border p-4 text-sm", preview.err ? "border-warning/40" : "border-border")}>
            {preview.err ? <p className="text-warning">{t(`invalid.${preview.err}`)}</p> : <p>{t("depositPreview", { n: formatNumber(Number(fromBaseUnits(preview.deposit, decimals)), "en"), symbol: project.tokenSymbol })}</p>}
            <p className="mt-1 text-xs text-fg-subtle">{t("createNote")}</p>
          </div>
          <StillNeeded className="mt-3" items={[[!f.price, t("f.price", { symbol: project.tokenSymbol })], [!f.hardCap, t("f.hardCap")]]} />
          <SigningNotes network={network} className="mt-3" />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>{t("back")}</Button>
            <Button variant="metal" loading={busy} disabled={!!preview.err || !f.price || !f.hardCap} onClick={create}>{t("createSign")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
