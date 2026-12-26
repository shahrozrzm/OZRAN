"use client";
import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { toast } from "sonner";
import { ArrowRightLeft, CheckCircle2, Clock, ExternalLink, Flame, History, Lock, ShieldCheck, ShieldQuestion, User, Waves } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Address, ErrorState, Notice, Progress, Skeleton, Stat } from "@/components/ui/misc";
import { WalletButton } from "@/components/shell/wallet-button";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { useNetwork } from "@/components/providers/network-provider";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { sendWithWallet, confirmOrThrow } from "@/lib/client/send-tx";
import { explorerUrl } from "@/lib/solana/constants";
import { tokenPicture } from "@/lib/picture-hosts";
import { formatNumber, fromBaseUnits, shortAddress } from "@/lib/utils";
import { buildMigrate, buildWithdrawLp, canonicalPool, curveSolVaultPda, migrationPoolSigner, parseCurveJson, spotPrice, vestedAt } from "@/lib/launchpad/curve";
import { compareVesting } from "@/lib/launchpad/vesting-check";
import { ReportButton } from "@/components/reports/report-button";
import { TradePanel } from "./trade-panel";
import { CurveAnalytics } from "./curve-analytics";
import { PhaseBadge, fmtPrice, lamportsToSol, shortDuration, txErrorKey, useNowSec, type CurveView, type LockView, type MigrationView } from "./shared";

type DetailRes = {
  curve: CurveView; chain: Record<string, unknown>; now: number; supply: string | null; migrations: MigrationView[]; locks: LockView[];
  project: { slug: string; name: string; status: string; tokenomics: { label: string; percent: number }[] | null } | null;
};
type ConfigRes = { autoMigration: boolean };

export function CurveDetail({ address }: { address: string }) {
  const t = useTranslations("curves");
  const locale = useLocale();
  const { network } = useNetwork();
  const { data, error, loading, refresh } = useApi<DetailRes>(`/api/launchpad/curves/${address}?network=${network}`, { refreshMs: 10_000 });
  const cfg = useApi<ConfigRes>(`/api/launchpad/curve-config?network=${network}`);
  const now = useNowSec();
  const chain = useMemo(() => (data ? parseCurveJson(data.chain) : null), [data]);
  if (error) return <ErrorState error={error} message={error.message} onRetry={refresh} />;
  if (loading && !data) return <Skeleton className="h-96" />;
  if (!data || !chain) return null;
  const c = data.curve;
  const price = spotPrice(chain.vs, chain.vt, c.decimals);
  // Program accounts that hold this token: named in the holders table so they are not mistaken for whales.
  const special: Record<string, string> = { [address]: t("analytics.curveVault"), [curveSolVaultPda(chain.address).toBase58()]: t("analytics.curveVault") };

  return (
    <div className="grid gap-5" data-testid="curve-detail">
      <Card>
        <CardContent className="grid gap-4 p-5">
          <div className="flex flex-wrap items-start gap-4">
            {tokenPicture(c.imageUrl)
              // eslint-disable-next-line @next/next/no-img-element -- several outside hosts
              ? <img src={tokenPicture(c.imageUrl)!} alt="" referrerPolicy="no-referrer" className="size-14 rounded-2xl object-cover" />
              : <span className="grid size-14 place-items-center rounded-2xl bg-surface-3 text-lg font-semibold">{(c.tokenSymbol ?? "?").slice(0, 2)}</span>}
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-display text-xl font-semibold">{c.tokenName ?? shortAddress(c.mint)} <span className="text-fg-subtle">{c.tokenSymbol}</span></h2>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                <PhaseBadge phase={c.phase} />
                <Badge tone="neutral">{c.lpMode === "burn" ? <Flame /> : <Lock />}{c.lpMode === "burn" ? t("lp.burn") : t("lp.lockFor", { days: Math.round(c.lpLockSeconds / 86_400) })}</Badge>
                <span>{t("mint")} <Address value={c.mint} href={explorerUrl("token", c.mint, network)} /></span>
                <span>{t("curveAccount")} <Address value={c.address} href={explorerUrl("address", c.address, network)} /></span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="secondary"><Link href={`/app/launchpad/creators/${c.creator}`}><User /> {t("creatorProfile")}</Link></Button>
              <Button asChild size="sm" variant="ghost"><Link href={`/app/trust?mint=${c.mint}`}><ShieldQuestion /> {t("trustScore")}</Link></Button>
              <ReportButton type="curve" id={c.address} network={network} name={c.tokenName ?? shortAddress(c.mint)} />
            </div>
          </div>
          {c.hidden && <Notice tone="warning"><span data-testid="curve-hidden-note">{t("hiddenNote")}</span></Notice>}
          {c.phase === "ACTIVE" && (
            <div data-testid="curve-progress">
              <div className="mb-1 flex justify-between text-xs text-fg-muted">
                <span>{t("progressTo", { sol: formatNumber(lamportsToSol(c.graduationSol), locale, { maxFrac: 3 }) })}</span>
                <span className="tabular">{formatNumber(lamportsToSol(c.realSol), locale, { maxFrac: 4 })} SOL · {formatNumber(c.progressBps / 100, locale, { maxFrac: 2 })}%</span>
              </div>
              <Progress value={c.progressBps / 100} grow />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label={t("price")} value={<span dir="ltr">{fmtPrice(price)} SOL</span>} />
            <Stat label={t("volume")} value={`${formatNumber(lamportsToSol(c.volumeSol), locale, { maxFrac: 3 })} SOL`} />
            <Stat label={t("trades")} value={`${c.buys + c.sells}`} sub={t("analytics.buysSells", { buys: c.buys, sells: c.sells })} />
            <Stat label={t("fees")} value={`${(c.platformFeeBps + c.creatorFeeBps) / 100}%`} sub={t("feeSplit", { p: c.platformFeeBps / 100, c: c.creatorFeeBps / 100 })} />
          </div>
          {data.project
            ? <Notice tone="signal"><span>{t("linkedProject")} <Link className="underline" href={`/app/launchpad/${data.project.slug}`}>{data.project.name}</Link>. {t("reviewNotAudit")}</span></Notice>
            : <p className="text-xs text-fg-subtle">{t("unreviewed")}</p>}
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid min-w-0 gap-5">
          <ProtectionCard c={c} now={now} />
          <MigrationCard data={data} autoMigration={!!cfg.data?.autoMigration} onDone={refresh} now={now} />
          {c.phase === "MIGRATED" && <LiquidityCard mint={c.mint} network={network} />}
          <LocksCard data={data} now={now} />
          <CurveAnalytics address={address} network={network} special={special} />
          <TradesCard address={address} network={network} decimals={c.decimals} />
        </div>
        <div className="order-first grid content-start gap-5 lg:order-none">
          <TradePanel curve={chain} decimals={c.decimals} network={network} now={now} onTraded={refresh} />
          <Card>
            <CardContent className="grid gap-2 p-4 text-xs text-fg-muted">
              <p>{t("treasuryNote", { addr: shortAddress(c.platformTreasury) })} {c.ozranTreasury ? <Badge tone="positive">{t("ozranTreasury")}</Badge> : <Badge tone="warning">{t("otherTreasury")}</Badge>}</p>
              {!c.ozranTreasury && <p className="text-warning" data-testid="curve-unlisted-note">{t("otherTreasuryUnlisted")}</p>}
              <p>{t("indexedAt", { time: new Date(c.indexedAt).toLocaleTimeString(locale) })}</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function ProtectionCard({ c, now }: { c: CurveView; now: number }) {
  const t = useTranslations("curves.protection");
  const locale = useLocale();
  const end = Date.parse(c.protectionEndAt) / 1000;
  const start = Date.parse(c.startAt) / 1000;
  const active = now < end;
  const p = c.protection;
  const sol = (x: string) => (BigInt(x) === 0n ? t("none") : `${formatNumber(lamportsToSol(x), locale, { maxFrac: 4 })} SOL`);
  const tok = (x: string) => (BigInt(x) === 0n ? t("none") : fromBaseUnits(BigInt(x), c.decimals));
  return (
    <Card data-testid="curve-protection">
      <CardHeader className="flex-col gap-1">
        <CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="size-4" /> {t("title")} {active && <Badge tone="accent">{t("active")}</Badge>}</CardTitle>
        <CardDescription>{t("desc")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <div>
          <p className="mb-2 flex items-center gap-2 font-medium"><CheckCircle2 className="size-4 text-positive" /> {t("enforced")}</p>
          <dl className="grid gap-1.5 text-xs sm:grid-cols-2">
            <Item k={t("start")} v={new Date(start * 1000).toLocaleString(locale)} />
            <Item k={t("window")} v={end > start ? `${shortDuration(end - start)}${active ? ` · ${t("left", { time: shortDuration(end - now) })}` : ""}` : t("none")} />
            <Item k={t("protectionMaxBuy")} v={sol(p.protectionMaxBuySol)} />
            <Item k={t("noSell")} v={p.noSell ? t("yes") : t("no")} />
            <Item k={t("oneBuyPerSlot")} v={p.oneBuyPerSlot ? t("yes") : t("no")} />
            <Item k={t("maxBuy")} v={sol(p.maxBuySol)} />
            <Item k={t("maxSell")} v={tok(p.maxSellTokens)} />
            <Item k={t("maxWallet")} v={tok(p.maxWalletTokens)} />
          </dl>
        </div>
        <p className="rounded-xl bg-surface-2 p-3 text-xs text-fg-muted">{t("limits")}</p>
      </CardContent>
    </Card>
  );
}
function Item({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-3 border-b border-border/60 py-1"><dt className="text-fg-muted">{k}</dt><dd className="text-end tabular" dir="ltr">{v}</dd></div>;
}

function MigrationCard({ data, autoMigration, onDone, now }: { data: DetailRes; autoMigration: boolean; onDone: () => void; now: number }) {
  const t = useTranslations("curves.migration");
  const te = useTranslations("curves.errors");
  const locale = useLocale();
  const { network } = useNetwork();
  const { connection } = useConnection();
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const c = data.curve;
  const chain = parseCurveJson(data.chain);
  const graduated = chain.status === "graduated";
  const isCreator = useMyWallet().address === c.creator;
  const unlockAt = c.lpUnlockAt ? Date.parse(c.lpUnlockAt) / 1000 : 0;
  const canWithdraw = c.phase === "MIGRATED" && c.lpMode === "lock" && !c.lpWithdrawn && isCreator && now >= unlockAt;

  async function run(kind: "migrate" | "withdraw") {
    if (!wallet.publicKey) return;
    setBusy(true);
    try {
      // Someone may have opened a pool at the canonical address first: then the pool goes at a fresh address that signs.
      const pool = kind === "migrate" ? migrationPoolSigner(!!(await connection.getAccountInfo(canonicalPool(chain), "confirmed"))) : null;
      const ixs = kind === "migrate"
        ? buildMigrate({ payer: wallet.publicKey, curve: chain, pool: pool?.publicKey })
        : buildWithdrawLp({ creator: wallet.publicKey, curve: { address: chain.address, lpMint: new PublicKey(c.lpMint!) } });
      const { signature, lastValidBlockHeight } = await sendWithWallet(connection, wallet, ixs, pool ? [pool] : []);
      await confirmOrThrow(connection, signature, lastValidBlockHeight);
      const path = kind === "migrate" ? "migrate" : "sync";
      await api(`/api/launchpad/curves/${c.address}/${path}`, { method: "POST", json: { network, signature } }).catch(() => {});
      toast.success(t(kind === "migrate" ? "migrated" : "withdrawn"));
      onDone();
    } catch (e) {
      toast.error(te(txErrorKey(e instanceof Error ? e.message : String(e))));
    } finally { setBusy(false); }
  }

  return (
    <Card data-testid="curve-migration">
      <CardHeader className="flex-col gap-1">
        <CardTitle className="flex items-center gap-2 text-base"><ArrowRightLeft className="size-4" /> {t("title")}</CardTitle>
        <CardDescription>{t("desc", { sol: formatNumber(lamportsToSol(c.graduationSol), locale, { maxFrac: 3 }) })}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <ol className="grid gap-1 text-xs sm:grid-cols-3">
          {(["ACTIVE", "THRESHOLD_REACHED", "MIGRATED"] as const).map((p, i) => {
            const done = c.phase === "MIGRATED" || (i === 0) || (i === 1 && c.phase !== "ACTIVE");
            return <li key={p} className={done ? "text-fg" : "text-fg-subtle"}>{i + 1}. {t(`steps.${p}`)}</li>;
          })}
        </ol>
        <p className="text-xs text-fg-muted">{t(`phaseNote.${c.phase}`)}</p>
        {graduated && (
          <>
            <p className="text-xs text-fg-muted">{autoMigration ? t("auto") : t("noAuto")}</p>
            {c.nextMigrationAt && <p className="text-xs text-fg-subtle"><Clock className="me-1 inline size-3" />{t("nextAttempt", { time: new Date(c.nextMigrationAt).toLocaleTimeString(locale), n: c.migrationAttempts })}</p>}
            {c.lastMigrationError && <Notice tone="warning">{t("lastError")}: <span className="font-mono text-[11px]" dir="ltr">{c.lastMigrationError.slice(0, 160)}</span></Notice>}
            <Button onClick={() => run("migrate")} loading={busy} disabled={!wallet.publicKey} data-testid="curve-migrate">{t("complete")}</Button>
            <p className="text-[11px] text-fg-subtle">{t("completeNote")}</p>
          </>
        )}
        {c.phase === "MIGRATED" && c.pool && (
          <dl className="grid gap-1.5 text-xs sm:grid-cols-2">
            <Item k={t("pool")} v={<a className="inline-flex items-center gap-1 underline" href={explorerUrl("address", c.pool, network)} target="_blank" rel="noopener noreferrer">{shortAddress(c.pool)} <ExternalLink className="size-3" /></a>} />
            <Item k={t("poolSol")} v={`${formatNumber(lamportsToSol(c.poolSol), locale, { maxFrac: 4 })} SOL`} />
            <Item k={t("poolTokens")} v={c.poolTokens ? fromBaseUnits(BigInt(c.poolTokens), c.decimals) : "—"} />
            <Item k={t("burnedTokens")} v={c.burnedTokens ? fromBaseUnits(BigInt(c.burnedTokens), c.decimals) : "—"} />
            <Item k={t("lp")} v={c.lpMode === "burn" ? t("lpBurned") : c.lpWithdrawn ? t("lpWithdrawn") : t("lpLockedUntil", { time: new Date(unlockAt * 1000).toLocaleString(locale) })} />
          </dl>
        )}
        {canWithdraw && (!wallet.publicKey ? <WalletButton variant="secondary" className="justify-self-start" /> : <Button variant="secondary" onClick={() => run("withdraw")} loading={busy} data-testid="curve-withdraw-lp">{t("withdrawLp")}</Button>)}
        {!!data.migrations.length && (
          <div>
            <p className="mb-1 flex items-center gap-1 text-xs font-medium"><History className="size-3" /> {t("history")}</p>
            <ul className="grid gap-1 text-xs" data-testid="curve-migration-history">
              {data.migrations.map((m) => (
                <li key={`${m.attempt}-${m.startedAt}`} className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-1">
                  <span className="tabular text-fg-subtle">#{m.attempt}</span>
                  <Badge tone={m.status === "succeeded" ? "positive" : m.status === "failed" ? "warning" : "neutral"}>{t(`status.${m.status}`)}</Badge>
                  <span className="text-fg-muted">{t(`trigger.${m.trigger}`)}</span>
                  <span className="text-fg-subtle">{new Date(m.startedAt).toLocaleString(locale)}</span>
                  {m.signature && <a className="underline" href={explorerUrl("tx", m.signature, network)} target="_blank" rel="noopener noreferrer">{shortAddress(m.signature, 6, 6)}</a>}
                  {m.error && <span className="font-mono text-[10px] text-fg-subtle" dir="ltr">{m.error.slice(0, 80)}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type LiquidityRes = {
  poolsChecked: boolean;
  pools: { pool: string; reserveSol: string; reserveToken: string; lpBurnedPct: number | null; lpOzranLockedPct: number; lpOzranUnlockAt: string | null; lpElsewherePct: number | null; fromOzranCurve: boolean }[];
};
function LiquidityCard({ mint, network }: { mint: string; network: string }) {
  const t = useTranslations("curves.liquidity");
  const nowMs = useNowSec(30_000) * 1000;
  const locale = useLocale();
  const { data, loading } = useApi<LiquidityRes>(`/api/launchpad/liquidity?network=${network}&mint=${mint}`, { refreshMs: 60_000 });
  return (
    <Card data-testid="curve-liquidity">
      <CardHeader className="flex-col gap-1">
        <CardTitle className="flex items-center gap-2 text-base"><Waves className="size-4" /> {t("title")}</CardTitle>
        <CardDescription>{t("desc")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-xs">
        {loading && !data ? <Skeleton className="h-20" /> : !data?.poolsChecked ? <Notice tone="warning">{t("unavailable")}</Notice> : !data.pools.length ? <p className="text-fg-muted">{t("none")}</p> : data.pools.map((p) => {
          const burned = (p.lpBurnedPct ?? 0) >= 99;
          const locked = p.lpOzranLockedPct > 0 && p.lpOzranUnlockAt && Date.parse(p.lpOzranUnlockAt) > nowMs;
          return (
            <div key={p.pool} className="grid gap-1.5 rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Address value={p.pool} />
                {p.fromOzranCurve && <Badge tone="accent">{t("fromCurve")}</Badge>}
                {burned && <Badge tone="positive"><Flame />{t("burned")}</Badge>}
                {locked && <Badge tone="positive"><Lock />{t("locked")}</Badge>}
              </div>
              <Item k={t("reserves")} v={`${formatNumber(lamportsToSol(p.reserveSol), locale, { maxFrac: 4 })} SOL`} />
              <Item k={t("lpBurned")} v={p.lpBurnedPct == null ? "—" : `${formatNumber(p.lpBurnedPct, locale, { maxFrac: 2 })}%`} />
              <Item k={t("lpLocked")} v={`${formatNumber(p.lpOzranLockedPct, locale, { maxFrac: 2 })}%${p.lpOzranUnlockAt ? ` · ${new Date(p.lpOzranUnlockAt).toLocaleDateString(locale)}` : ""}`} />
              <Item k={t("lpElsewhere")} v={p.lpElsewherePct == null ? "—" : `${formatNumber(p.lpElsewherePct, locale, { maxFrac: 2 })}%`} />
            </div>
          );
        })}
        <p className="text-fg-subtle">{t("elsewhereNote")}</p>
      </CardContent>
    </Card>
  );
}

function LocksCard({ data, now }: { data: DetailRes; now: number }) {
  const t = useTranslations("curves.locks");
  const locale = useLocale();
  const c = data.curve;
  const supply = data.supply ? BigInt(data.supply) : 0n;
  const cmp = compareVesting(data.project?.tokenomics ?? null, data.locks.map((l) => ({ category: l.category, total: BigInt(l.total), claimed: BigInt(l.claimed), endAt: Date.parse(l.endAt) / 1000 })), supply, now);
  return (
    <Card data-testid="curve-locks">
      <CardHeader className="flex-col gap-1">
        <CardTitle className="flex items-center gap-2 text-base"><Lock className="size-4" /> {t("title")}</CardTitle>
        <CardDescription>{t("desc")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-xs">
        {!data.locks.length ? <p className="text-fg-muted">{t("none")}</p> : (
          <ul className="grid gap-2">
            {data.locks.map((l) => {
              const total = BigInt(l.total);
              const vested = vestedAt({ total, startTs: Date.parse(l.startAt) / 1000, cliffTs: Date.parse(l.cliffAt) / 1000, endTs: Date.parse(l.endAt) / 1000, tranches: l.tranches.map((x) => ({ ts: x.ts, amount: BigInt(x.amount) })) }, now);
              return (
                <li key={l.address} className="grid gap-1 rounded-xl border border-border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="positive"><ShieldCheck />{t("verified")}</Badge>
                    <span className="font-medium">{t(`category.${l.category}`)}</span>
                    <span className="text-fg-subtle">{supply > 0n ? `${formatNumber(Number((total * 10_000n) / supply) / 100, locale, { maxFrac: 2 })}% ${t("ofSupply")}` : ""}</span>
                    <Address value={l.address} />
                  </div>
                  <Item k={t("beneficiary")} v={shortAddress(l.beneficiary)} />
                  <Item k={t("amount")} v={fromBaseUnits(total, c.decimals)} />
                  <Item k={t("vested")} v={`${fromBaseUnits(vested, c.decimals)} · ${t("claimed")} ${fromBaseUnits(BigInt(l.claimed), c.decimals)}`} />
                  <Item k={t("ends")} v={new Date(l.endAt).toLocaleString(locale)} />
                </li>
              );
            })}
          </ul>
        )}
        <div data-testid="vesting-compare">
          <p className="mb-1 font-medium">{t("compareTitle")}</p>
          {!cmp.hasDeclaration ? <p className="text-fg-muted">{t("noDeclaration")}</p> : (
            <table className="w-full">
              <thead><tr className="text-fg-subtle"><th className="text-start">{t("categoryCol")}</th><th className="text-end">{t("declared")}</th><th className="text-end">{t("lockedOnChain")}</th><th className="text-end">{t("result")}</th></tr></thead>
              <tbody>
                {cmp.rows.map((r) => (
                  <tr key={r.category} className="border-t border-border/60">
                    <td className="py-1">{t(`category.${r.category}`)}</td>
                    <td className="text-end tabular">{r.declaredPct}%</td>
                    <td className="text-end tabular">{formatNumber(r.lockedPct, locale, { maxFrac: 2 })}%</td>
                    <td className="text-end"><Badge tone={r.status === "covered" ? "positive" : r.status === "partial" ? "warning" : r.status === "none" ? "negative" : "neutral"}>{t(`status.${r.status}`)}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-2 text-fg-subtle">{t("compareNote")}</p>
        </div>
        <Link href={`/app/launchpad/locks?mint=${c.mint}`} className="text-accent underline">{t("manage")}</Link>
      </CardContent>
    </Card>
  );
}

type TradesRes = { items: { signature: string; trader: string; isBuy: boolean; solAmount: string; tokenAmount: string; ts: string }[]; next: string | null };
function TradesCard({ address, network, decimals }: { address: string; network: string; decimals: number }) {
  const t = useTranslations("curves.tradesTable");
  const locale = useLocale();
  const { data, error, refresh } = useApi<TradesRes>(`/api/launchpad/curves/${address}/trades?network=${network}&limit=30`, { refreshMs: 15_000 });
  return (
    <Card data-testid="curve-trades">
      <CardHeader className="flex-col gap-1"><CardTitle className="text-base">{t("title")}</CardTitle></CardHeader>
      <CardContent className="overflow-x-auto">
        {error ? <ErrorState message={error.message} onRetry={refresh} /> : !data ? <Skeleton className="h-20" /> : !data.items.length ? <p className="text-sm text-fg-muted">{t("none")}</p> : (
          <table className="w-full text-xs">
            <thead><tr className="text-fg-subtle"><th className="py-1 text-start">{t("time")}</th><th className="text-start">{t("side")}</th><th className="text-end">SOL</th><th className="text-end">{t("tokens")}</th><th className="text-end">{t("trader")}</th><th /></tr></thead>
            <tbody>
              {data.items.map((x) => (
                <tr key={x.signature + x.ts} className="border-t border-border/60">
                  <td className="py-1.5 text-fg-muted">{new Date(x.ts).toLocaleTimeString(locale)}</td>
                  <td className={x.isBuy ? "text-positive" : "text-negative"}>{x.isBuy ? t("buy") : t("sell")}</td>
                  <td className="text-end tabular">{formatNumber(lamportsToSol(x.solAmount), locale, { maxFrac: 4 })}</td>
                  <td className="text-end tabular">{formatNumber(Number(x.tokenAmount) / 10 ** decimals, locale, { compact: true })}</td>
                  <td className="text-end"><Link className="underline" href={`/app/launchpad/creators/${x.trader}`}>{shortAddress(x.trader)}</Link></td>
                  <td className="text-end"><a href={explorerUrl("tx", x.signature, network as "devnet")} target="_blank" rel="noopener noreferrer" aria-label={t("explorer")}><ExternalLink className="inline size-3" /></a></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
