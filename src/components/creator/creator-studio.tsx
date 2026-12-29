"use client";
/**
 * Creator Studio: the signed-in creator's tokens, curves, projects and locks in one place. Data comes from
 * /api/me/creator, which only returns records tied to this account or its verified wallets.
 */
import { useLocale, useTranslations } from "next-intl";
import { motion } from "motion/react";
import { AlertTriangle, Coins, ExternalLink, FolderKanban, LockKeyhole, PlusCircle, Rocket, TrendingUp } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { AnimatedNumber } from "@/components/ui/live";
import { useApi } from "@/lib/client/use-fetch";
import { explorerUrl } from "@/lib/solana/constants";
import { cn, formatNumber, fromBaseUnits } from "@/lib/utils";

type Net = "devnet" | "mainnet";
const NET: Record<Net, string> = { devnet: "Devnet", mainnet: "Mainnet" };
type Curve = {
  id: string; address: string; network: Net; mint: string; tokenName: string | null; tokenSymbol: string | null; phase: string; progressBps: number;
  buys: number; sells: number; volumeSol: string; creatorFeeBps: number; lpMode: string; lpUnlockAt: string | null; pool: string | null;
  creatorFeesLamports: string; indexedTrades: number; lastMigrationError: string | null; startAt: string;
};
type Data = {
  wallets: string[];
  summary: { tokens: number; activeCurves: number; migratedCurves: number; needsAttention: number; projects: number; locks: number; creatorFeesLamports: Record<Net, string>; platformFeesPaidLamports: Record<Net, string> };
  tokens: { id: string; mint: string; network: Net; name: string; symbol: string; createdAt: string; createSignature: string }[];
  curves: Curve[];
  projects: { id: string; slug: string; name: string; tokenSymbol: string; network: Net; status: string; updatedAt: string }[];
  locks: { address: string; network: Net; mint: string; category: string; total: string; claimed: string; symbol: string | null; decimals: number | null; cliffAt: string; endAt: string; beneficiary: string }[];
};

const phaseTone: Record<string, "positive" | "signal" | "warning" | "negative" | "neutral"> = {
  ACTIVE: "signal", THRESHOLD_REACHED: "warning", MIGRATION_PENDING: "warning", MIGRATED: "positive", MIGRATION_FAILED: "negative", MANUAL_INTERVENTION: "negative",
};
const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;

export function CreatorStudio() {
  const t = useTranslations("creatorStudio");
  const ts = useTranslations("launchpad.status");
  const tl = useTranslations("curves.locks.category");
  const locale = useLocale();
  const { data, error, loading, refresh } = useApi<Data>("/api/me/creator", { refreshMs: 60_000 });
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (loading && !data) return <div className="grid gap-4"><Skeleton className="h-28" /><Skeleton className="h-64" /></div>;
  if (!data) return null;
  const s = data.summary;
  const sol = (l: string) => formatNumber(Number(l) / 1e9, locale, { maxFrac: 4 });
  const date = (d: string) => new Date(d).toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric" });
  // Claimed of locked. Without the token's decimals only the share can be told, never raw base units.
  const lockAmount = (l: Data["locks"][number]) => {
    const total = BigInt(l.total), claimed = BigInt(l.claimed);
    if (l.decimals == null) return `${formatNumber(total > 0n ? Number((claimed * 10_000n) / total) / 100 : 0, locale)}%`;
    const amount = (v: bigint) => formatNumber(Number(fromBaseUnits(v, l.decimals!)), locale, { maxFrac: 4 });
    return `${amount(claimed)} / ${amount(total)}`;
  };
  const empty = !data.tokens.length && !data.curves.length && !data.projects.length && !data.locks.length;

  return (
    <div className="grid gap-5" data-testid="creator-studio">
      {!data.wallets.length && <Notice tone="warning" title={t("noWalletTitle")}>{t("noWallet")} <Link href="/app/settings" className="underline">{t("settingsLink")}</Link></Notice>}

      <section aria-label={t("summary")} className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="creator-summary">
        <Tile label={t("tiles.tokens")} value={s.tokens} />
        <Tile label={t("tiles.activeCurves")} value={s.activeCurves} />
        <Tile label={t("tiles.migrated")} value={s.migratedCurves} />
        <Tile label={t("tiles.attention")} value={s.needsAttention} warn={s.needsAttention > 0} />
        <Tile label={t("tiles.feesDevnet")} value={Number(s.creatorFeesLamports.devnet) / 1e9} format={(v) => `${formatNumber(v, locale, { maxFrac: 4 })} SOL`} />
        <Tile label={t("tiles.feesMainnet")} value={Number(s.creatorFeesLamports.mainnet) / 1e9} format={(v) => `${formatNumber(v, locale, { maxFrac: 4 })} SOL`} />
        <Tile label={t("tiles.locks")} value={s.locks} />
        <Tile label={t("tiles.platformPaid")} value={Number(s.platformFeesPaidLamports.mainnet) / 1e9} format={(v) => `${formatNumber(v, locale, { maxFrac: 4 })} SOL`} sub={s.platformFeesPaidLamports.devnet === "0" ? undefined : t("tiles.platformPaidTest", { amount: sol(s.platformFeesPaidLamports.devnet) })} />
      </section>
      <p className="text-xs text-fg-subtle">{t("feesNote")}</p>

      {empty ? (
        <EmptyState icon={<Rocket className="size-5" />} title={t("emptyTitle")} description={t("empty")}
          action={<div className="flex flex-wrap justify-center gap-2"><Button asChild><Link href="/app/create"><PlusCircle /> {t("createToken")}</Link></Button><Button asChild variant="outline"><Link href="/app/launchpad/curves/new"><TrendingUp /> {t("launchCurve")}</Link></Button></div>} />
      ) : (
        <>
          <Card data-testid="creator-curves">
            <CardHeader className="flex-col gap-1"><CardTitle className="flex items-center gap-2 text-base"><TrendingUp className="size-4" aria-hidden /> {t("curvesTitle")}</CardTitle><CardDescription>{t("curvesDesc")}</CardDescription></CardHeader>
            <CardContent className="grid gap-3">
              {!data.curves.length ? <p className="text-sm text-fg-muted">{t("noCurves")} <Link href="/app/launchpad/curves/new" className="underline">{t("launchCurve")}</Link></p> : data.curves.map((c) => (
                <div key={c.id} className="grid gap-2 rounded-xl border border-border p-3" data-testid="creator-curve">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/app/launchpad/curves/${c.address}`} className="font-medium hover:underline">{c.tokenSymbol ?? short(c.mint)} <span className="text-xs text-fg-subtle">{c.tokenName}</span></Link>
                    <div className="flex flex-wrap gap-1.5"><Badge>{NET[c.network]}</Badge><Badge tone={phaseTone[c.phase] ?? "neutral"}>{t(`phase.${c.phase}`)}</Badge></div>
                  </div>
                  <div className="grid gap-1">
                    <div className="flex justify-between text-xs text-fg-muted"><span>{t("progress")}</span><span className="tabular" dir="ltr">{formatNumber(c.progressBps / 100, locale, { maxFrac: 1 })}%</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(c.progressBps / 100)} aria-label={t("progress")}>
                      <motion.div className="h-full origin-left rounded-full bg-signal rtl:origin-right" initial={{ scaleX: 0 }} animate={{ scaleX: c.progressBps / 10_000 }} transition={{ duration: 0.6, ease: "easeOut" }} />
                    </div>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                    <Stat k={t("trades")} v={formatNumber(c.buys + c.sells, locale)} />
                    <Stat k={t("volume")} v={`${sol(c.volumeSol)} SOL`} />
                    <Stat k={t("creatorFees")} v={`${sol(c.creatorFeesLamports)} SOL`} />
                    <Stat k={t("lp")} v={c.lpMode === "burn" ? t("lpBurn") : c.lpUnlockAt ? t("lpLockUntil", { date: date(c.lpUnlockAt) }) : t("lpLock")} />
                  </dl>
                  {c.lastMigrationError && (c.phase === "MIGRATION_FAILED" || c.phase === "MANUAL_INTERVENTION") && (
                    <Notice tone="negative" icon={<AlertTriangle className="size-4" />}>{t("migrationError")} <code className="break-all text-[11px]" dir="ltr">{c.lastMigrationError.slice(0, 160)}</code></Notice>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card data-testid="creator-tokens">
              <CardHeader className="flex-col gap-1"><CardTitle className="flex items-center gap-2 text-base"><Coins className="size-4" aria-hidden /> {t("tokensTitle")}</CardTitle></CardHeader>
              <CardContent className="grid gap-2 text-sm">
                {!data.tokens.length ? <p className="text-fg-muted">{t("noTokens")}</p> : data.tokens.map((tk) => (
                  <div key={tk.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 py-1.5 last:border-0">
                    <Link href={`/app/tokens/${tk.id}`} className="hover:underline">{tk.symbol} <span className="text-xs text-fg-subtle">{tk.name}</span></Link>
                    <span className="flex items-center gap-2 text-xs">
                      <Badge>{NET[tk.network]}</Badge>
                      <Link href={`/app/launchpad/curves/new?mint=${tk.mint}`} className="text-fg-muted underline">{t("launchCurve")}</Link>
                      <a href={explorerUrl("tx", tk.createSignature, tk.network)} target="_blank" rel="noreferrer" aria-label={t("viewTx")} className="text-fg-muted"><ExternalLink className="size-3.5" /></a>
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card data-testid="creator-projects">
              <CardHeader className="flex-col gap-1"><CardTitle className="flex items-center gap-2 text-base"><FolderKanban className="size-4" aria-hidden /> {t("projectsTitle")}</CardTitle></CardHeader>
              <CardContent className="grid gap-2 text-sm">
                {!data.projects.length ? <p className="text-fg-muted">{t("noProjects")} <Link href="/app/launchpad/new" className="underline">{t("submitProject")}</Link></p> : data.projects.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 py-1.5 last:border-0">
                    <Link href={`/app/launchpad/${p.slug}`} className="hover:underline">{p.name} <span className="text-xs text-fg-subtle">{p.tokenSymbol}</span></Link>
                    <Badge>{ts.has(p.status as "DRAFT") ? ts(p.status as "DRAFT") : p.status}</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <Card data-testid="creator-locks">
            <CardHeader className="flex-col gap-1"><CardTitle className="flex items-center gap-2 text-base"><LockKeyhole className="size-4" aria-hidden /> {t("locksTitle")}</CardTitle><CardDescription>{t("locksDesc")}</CardDescription></CardHeader>
            <CardContent className="grid gap-2 text-xs">
              {!data.locks.length ? <p className="text-sm text-fg-muted">{t("noLocks")} <Link href="/app/launchpad/locks" className="underline">{t("createLock")}</Link></p> : data.locks.map((l) => (
                <div key={l.address} className="grid gap-1 border-b border-border/60 py-1.5 last:border-0 sm:grid-cols-4 sm:items-center">
                  <span dir="ltr">{l.symbol && <span className="font-medium">{l.symbol} </span>}<span className="font-mono">{short(l.mint)}</span></span>
                  <span>{tl.has(l.category as "team") ? tl(l.category as "team") : l.category} · <Badge>{NET[l.network]}</Badge></span>
                  <span className="tabular" dir="ltr">{lockAmount(l)}</span>
                  <span className="text-fg-muted">{t("lockEnds", { date: date(l.endAt) })}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, format, warn, sub }: { label: string; value: number; format?: (v: number) => string; warn?: boolean; sub?: string }) {
  const locale = useLocale();
  return (
    <div className={cn("rounded-xl border border-border bg-surface/60 p-3", warn && "border-negative/40")}>
      <div className="text-xs text-fg-muted">{label}</div>
      <AnimatedNumber value={value} format={format ?? ((v) => formatNumber(Math.round(v), locale))} className={cn("mt-1 block font-display text-xl font-semibold tabular", warn && "text-negative")} />
      {sub && <div className="mt-0.5 text-xs text-fg-subtle">{sub}</div>}
    </div>
  );
}
function Stat({ k, v }: { k: string; v: string }) {
  return <div><dt className="text-fg-subtle">{k}</dt><dd className="tabular" dir="ltr">{v}</dd></div>;
}

