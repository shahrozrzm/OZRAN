"use client";
import { useLocale, useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDownLeft, ArrowUpRight, BadgeCheck, CircleAlert, CircleCheck, CircleX, Fingerprint, Gift, Info, Lock, Radio, Undo2, Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Address, CopyButton, ErrorState, Skeleton } from "@/components/ui/misc";
import { AnimatedNumber, Countdown, LiveDot, ProgressRing, ScoreDial } from "@/components/ui/live";
import { useApi } from "@/lib/client/use-fetch";
import { useNow } from "@/lib/client/use-now";
import { explorerUrl } from "@/lib/solana/constants";
import { formatNumber, cn } from "@/lib/utils";
import { BUCKET_EDGES_SOL, type Activity, type CheckState, type PassportCheck } from "@/lib/launchpad/passport";

type Network = "devnet" | "mainnet";
export type PassportView = {
  network: Network; sale: string; slot: number; programId: string; phase: string;
  state: Record<string, string | number | boolean | null>;
  mint: { mintAuthority: string | null; freezeAuthority: string | null; supply: string; decimals: number } | null;
  vaultTokens: string | null; checks: PassportCheck[]; score: number; grade: string;
  concentration: { count: number; total: string; top1Pct: number; top10Pct: number; hhi: number; buckets: number[] };
  topContributors: { wallet: string; amount: string }[]; fingerprint: string; evaluatedAt: number;
};

const sol = (lamports: string | number | bigint) => Number(lamports) / 1e9;

/** The whole room: live progress and activity on the left, the Integrity Passport on the right. */
export function SaleRoom({ network, sale }: { network: Network; sale: string }) {
  const q = `network=${network}&sale=${encodeURIComponent(sale)}`;
  const passport = useApi<PassportView>(`/api/launchpad/passport?${q}`, { refreshMs: 30_000 });
  const activity = useApi<{ items: Activity[] }>(`/api/launchpad/activity?${q}`, { refreshMs: 12_000 });
  if (passport.error) return <ErrorState error={passport.error} message={passport.error.message} onRetry={passport.refresh} />;
  if (!passport.data) return <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]"><Skeleton className="h-96" /><Skeleton className="h-96" /></div>;
  const p = passport.data;
  return (
    <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]" data-testid="sale-room">
      <div className="grid content-start gap-4">
        <LivePanel p={p} />
        <ActivityFeed network={network} items={activity.data?.items ?? null} failed={activity.error} onRetry={activity.refresh} />
        <Distribution p={p} />
      </div>
      <IntegrityPassport p={p} />
    </div>
  );
}

function LivePanel({ p }: { p: PassportView }) {
  const t = useTranslations("saleRoom");
  const locale = useLocale();
  const s = p.state;
  const raised = sol(String(s.totalRaised)), hard = sol(String(s.hardCap)), soft = sol(String(s.softCap));
  const start = Number(s.startTs), end = Number(s.endTs);
  const live = p.phase === "live";
  const fmt = (v: number) => `${formatNumber(v, locale, { maxFrac: v < 10 ? 3 : 2 })} SOL`;
  const units = { d: t("units.d"), h: t("units.h"), m: t("units.m"), s: t("units.s") };
  return (
    <Card className="lp-hero overflow-hidden">
      <CardContent className="grid items-center gap-6 pt-6 sm:grid-cols-[auto_1fr]">
        <ProgressRing value={hard ? raised / hard : 0} marker={hard ? soft / hard : undefined} className="mx-auto">
          <span className="text-[11px] uppercase tracking-wider text-fg-subtle">{t("raised")}</span>
          <AnimatedNumber value={raised} format={fmt} className="font-display text-xl font-semibold" />
          <span className="text-xs text-fg-muted">{t("ofHard", { hard: fmt(hard) })}</span>
        </ProgressRing>
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {live ? <Badge tone="positive"><LiveDot className="me-1.5" />{t("phase.live")}</Badge> : <Badge tone="neutral">{t(`phase.${p.phase}`)}</Badge>}
            <Badge tone={p.network === "mainnet" ? "warning" : "neutral"}>{p.network === "mainnet" ? "Mainnet" : "Devnet"}</Badge>
            {s.paused === true && <Badge tone="warning">{t("paused")}</Badge>}
          </div>
          {p.phase === "upcoming" && <div><p className="mb-2 text-xs text-fg-muted">{t("startsIn")}</p><Countdown target={start} labels={units} /></div>}
          {live && <div><p className="mb-2 text-xs text-fg-muted">{t("endsIn")}</p><Countdown target={end} labels={units} /></div>}
          <div className="grid grid-cols-3 gap-3 text-sm">
            <Mini label={t("contributors")} value={<AnimatedNumber value={Number(s.contributors)} format={(v) => formatNumber(Math.round(v), locale)} />} />
            <Mini label={t("softCap")} value={fmt(soft)} sub={raised >= soft ? <span className="text-positive">{t("reached")}</span> : undefined} />
            <Mini label={t("perWallet")} value={fmt(sol(String(s.maxPerWallet)))} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function Mini({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface-2/85 p-3 backdrop-blur">
      <p className="text-[11px] text-fg-subtle">{label}</p>
      <p className="mt-1 truncate font-semibold tabular">{value}</p>
      {sub && <p className="text-[11px]">{sub}</p>}
    </div>
  );
}

const KIND_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  contribute: ArrowDownLeft, refund: Undo2, claim: Gift, finalize: BadgeCheck, sweep: ArrowUpRight, cancel: CircleX,
  reclaim_deposit: Undo2, initialize_sale: Radio, set_paused: Lock, close_contribution: CircleCheck, renounce_guardian: BadgeCheck,
};

function ActivityFeed({ network, items, failed, onRetry }: { network: Network; items: Activity[] | null; failed: Error | null; onRetry: () => void }) {
  const t = useTranslations("saleRoom");
  const locale = useLocale();
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2"><LiveDot tone="signal" />{t("activity")}</CardTitle>
        <span className="text-[11px] text-fg-subtle">{t("fromChain")}</span>
      </CardHeader>
      <CardContent>
        {failed ? <ErrorState message={failed.message} onRetry={onRetry} /> : !items ? <Skeleton className="h-40" /> : !items.length ? <p className="text-sm text-fg-subtle">{t("noActivity")}</p> : (
          <ul className="grid gap-1.5" data-testid="sale-activity">
            <AnimatePresence initial={false}>
              {items.map((a) => {
                const Icon = KIND_ICON[a.kind] ?? Info;
                return (
                  <motion.li key={a.signature} layout initial={{ opacity: 0, y: -8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}
                    className={cn("flex items-center gap-3 rounded-xl border border-transparent px-2 py-2 text-sm hover:border-border hover:bg-surface-2/50", a.failed && "opacity-60")}>
                    <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", a.kind === "contribute" ? "bg-positive/15 text-positive" : "bg-surface-3 text-fg-muted")}><Icon className="size-4" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{t.has(`kind.${a.kind}`) ? t(`kind.${a.kind}`) : a.kind}{a.failed && <span className="ms-2 text-xs text-negative">{t("failed")}</span>}</p>
                      <Address value={a.wallet} href={explorerUrl("tx", a.signature, network)} className="text-xs" />
                    </div>
                    <div className="text-end">
                      {a.lamports !== "0" && <p className="tabular font-semibold">{formatNumber(sol(a.lamports), locale, { maxFrac: 4 })} SOL</p>}
                      {a.time && <p className="text-[11px] text-fg-subtle"><RelTime ts={a.time} /></p>}
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function RelTime({ ts }: { ts: number }) {
  const locale = useLocale();
  const now = useNow();
  if (now === null) return null;
  const diff = ts - now;
  const abs = Math.abs(diff);
  const [v, u] = abs < 60 ? [diff, "second"] : abs < 3600 ? [diff / 60, "minute"] : abs < 86400 ? [diff / 3600, "hour"] : [diff / 86400, "day"];
  return <>{new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(Math.round(v), u as Intl.RelativeTimeFormatUnit)}</>;
}

function Distribution({ p }: { p: PassportView }) {
  const t = useTranslations("saleRoom");
  const locale = useLocale();
  const c = p.concentration;
  const max = Math.max(1, ...c.buckets);
  const edges = ["<" + BUCKET_EDGES_SOL[0], ...BUCKET_EDGES_SOL.slice(0, -1).map((e, i) => `${e}–${BUCKET_EDGES_SOL[i + 1]}`), "≥" + BUCKET_EDGES_SOL.at(-1)];
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Users className="size-4" />{t("distribution")}</CardTitle></CardHeader>
      <CardContent className="grid gap-5">
        {!c.count ? <p className="text-sm text-fg-subtle">{Number(p.state.contributors) > 0 ? t("receiptsClosed", { n: Number(p.state.contributors) }) : t("noContributors")}</p> : (
          <>
            <div className="grid grid-cols-3 gap-3 text-sm">
              <Mini label={t("top1")} value={`${formatNumber(c.top1Pct, locale, { maxFrac: 1 })}%`} />
              <Mini label={t("top10")} value={`${formatNumber(c.top10Pct, locale, { maxFrac: 1 })}%`} />
              <Mini label={t("hhi")} value={formatNumber(c.hhi, locale)} />
            </div>
            <div className="grid gap-2" role="list" aria-label={t("buckets")}>
              {c.buckets.map((n, i) => (
                <div key={i} className="grid grid-cols-[5.5rem_1fr_2rem] items-center gap-2 text-xs" role="listitem">
                  <span className="tabular text-fg-muted" dir="ltr">{edges[i]} SOL</span>
                  <div className="h-2.5 overflow-hidden rounded-full bg-surface-3">
                    <motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} whileInView={{ width: `${(n / max) * 100}%` }} viewport={{ once: true }} transition={{ duration: 0.8, delay: i * 0.08, ease: [0.22, 1, 0.36, 1] }} />
                  </div>
                  <span className="tabular text-end">{n}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

const STATE_STYLE: Record<CheckState, { icon: React.ComponentType<{ className?: string }>; cls: string }> = {
  pass: { icon: CircleCheck, cls: "text-positive" },
  warn: { icon: CircleAlert, cls: "text-warning" },
  fail: { icon: CircleX, cls: "text-negative" },
  info: { icon: Info, cls: "text-signal" },
};

export function IntegrityPassport({ p }: { p: PassportView }) {
  const t = useTranslations("saleRoom");
  const locale = useLocale();
  const dec = p.mint?.decimals;
  const tok = (v: string | number | undefined) => dec == null ? "—" : formatNumber(Number(v ?? 0) / 10 ** dec, locale, { compact: true });
  return (
    <Card className="relative h-fit overflow-hidden" data-testid="integrity-passport">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-accent/15 to-transparent" />
      <CardHeader className="relative">
        <CardTitle className="flex items-center gap-2"><BadgeCheck className="size-5 text-accent" />{t("passport")}</CardTitle>
        <p className="text-xs leading-relaxed text-fg-muted">{t("passportIntro")}</p>
      </CardHeader>
      <CardContent className="relative grid gap-5">
        <div className="grid place-items-center"><ScoreDial score={p.score} grade={p.grade} label={t("score")} /></div>
        <ul className="grid gap-2" data-testid="passport-checks">
          {p.checks.map((c, i) => {
            const st = STATE_STYLE[c.state];
            const vals = { ...c.values, owed: tok(c.values?.owed), held: tok(c.values?.held) };
            return (
              <motion.li key={c.key} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.05, duration: 0.35 }}
                className="flex gap-3 rounded-xl border border-border bg-surface-2/40 p-3" data-check={c.key} data-state={c.state}>
                  <st.icon className={cn("mt-0.5 size-4 shrink-0", st.cls)} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{t(`checks.${c.key}.title`)}</p>
                    <p className="text-xs leading-relaxed text-fg-muted">{t(`checks.${c.key}.${c.state}`, vals)}</p>
                  </div>
              </motion.li>
            );
          })}
        </ul>
        <div className="grid gap-2 rounded-xl border border-dashed border-border p-3 text-xs">
          <p className="flex items-center gap-2 font-medium"><Fingerprint className="size-4 text-accent" />{t("fingerprint")}</p>
          <div className="flex items-center gap-2"><code className="truncate font-mono text-[11px] text-fg-muted" dir="ltr">{p.fingerprint}</code><CopyButton value={p.fingerprint} /></div>
          <p className="text-fg-subtle">{t("fingerprintNote", { slot: formatNumber(p.slot, locale) })}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <a className="text-accent hover:underline" href={`/api/launchpad/passport?network=${p.network}&sale=${p.sale}`} target="_blank" rel="noopener">{t("rawJson")}</a>
            <a className="text-accent hover:underline" href={explorerUrl("address", p.sale, p.network)} target="_blank" rel="noopener noreferrer">{t("saleOnExplorer")}</a>
          </div>
        </div>
        <p className="text-[11px] leading-relaxed text-fg-subtle">{t("disclaimer")}</p>
      </CardContent>
    </Card>
  );
}
