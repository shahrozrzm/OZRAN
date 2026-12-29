"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Megaphone, Plus, Search, ShieldCheck, Flame, Lock, TrendingUp } from "lucide-react";
import { motion } from "motion/react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Progress, Skeleton } from "@/components/ui/misc";
import { useNetwork } from "@/components/providers/network-provider";
import { useApi } from "@/lib/client/use-fetch";
import { tokenPicture } from "@/lib/picture-hosts";
import { cn, formatNumber, shortAddress } from "@/lib/utils";
import { RANK_TABS, type RankItem, type RankTab } from "@/lib/launchpad/ranking";
import { PhaseBadge, type CurveView } from "./shared";

type ListRes = {
  network: string; tab: RankTab; window: string; criteria: string[]; items: RankItem[]; page: number; pages: number; total: number;
  sponsored: (CurveView & { sponsored: true })[];
};

/** Bonding-curve discovery: one published sort criterion per tab; sponsored items shown apart and labelled. */
export function CurveList() {
  const t = useTranslations("curves");
  const locale = useLocale();
  const { network } = useNetwork();
  const [tab, setTab] = useState<RankTab>("trending");
  const [window, setWindow] = useState("24h");
  const [q, setQ] = useState("");
  const [lpMode, setLpMode] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [protectedOnly, setProtectedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({
    network, tab, window, page: String(page), pageSize: "24",
    ...(q.trim() ? { q: q.trim() } : {}), ...(lpMode ? { lpMode } : {}), ...(reviewed ? { reviewed: "1" } : {}), ...(protectedOnly ? { protected: "1" } : {}),
  });
  const { data, error, loading, refresh } = useApi<ListRes>(`/api/launchpad/curves?${qs}`, { refreshMs: 30_000 });
  const reset = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(1); };

  return (
    <div className="grid gap-5" data-testid="curve-list">
      <Notice tone="warning" title={t("riskTitle")}>{t("risk")}</Notice>
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t("rank.label")}>
        {RANK_TABS.map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => reset(setTab)(k)} data-testid={`rank-${k}`}
            className={cn("rounded-full border px-3 py-1.5 text-sm transition-colors", tab === k ? "border-accent bg-accent/10 text-accent" : "border-border text-fg-muted hover:text-fg")}>
            {t(`rank.tabs.${k}`)}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
          <Input aria-label={t("rank.search")} placeholder={t("rank.search")} value={q} onChange={(e) => reset(setQ)(e.target.value)} className="ps-9" />
        </div>
        {(tab === "trending" || tab === "traders") && (
          <Select aria-label={t("rank.window")} value={window} onChange={(e) => reset(setWindow)(e.target.value)} className="w-28">
            {["1h", "24h", "7d"].map((w) => <option key={w} value={w}>{w}</option>)}
          </Select>
        )}
        <Select aria-label={t("rank.lpMode")} value={lpMode} onChange={(e) => reset(setLpMode)(e.target.value)} className="w-40">
          <option value="">{t("rank.anyLp")}</option><option value="burn">{t("lp.burn")}</option><option value="lock">{t("lp.lock")}</option>
        </Select>
        <label className="flex items-center gap-2 text-sm text-fg-muted"><input type="checkbox" checked={reviewed} onChange={(e) => reset(setReviewed)(e.target.checked)} /> {t("rank.reviewedOnly")}</label>
        <label className="flex items-center gap-2 text-sm text-fg-muted"><input type="checkbox" checked={protectedOnly} onChange={(e) => reset(setProtectedOnly)(e.target.checked)} /> {t("rank.protectedOnly")}</label>
        <Button asChild variant="metal"><Link href="/app/launchpad/curves/new"><Plus /> {t("create.cta")}</Link></Button>
      </div>
      <p className="text-xs text-fg-subtle" data-testid="rank-criteria">
        {t("rank.sortedBy")} {(data?.criteria ?? []).map((c) => t(`rank.keys.${c}`)).join(" → ")}. {t("rank.safetyNote")}
      </p>

      {!!data?.sponsored.length && (
        <Card className="border-signal/30" data-testid="sponsored">
          <CardContent className="grid gap-3 p-4">
            <p className="flex items-center gap-2 text-sm font-medium"><Megaphone className="size-4 text-signal" /> {t("rank.sponsoredTitle")}</p>
            <p className="text-xs text-fg-muted">{t("rank.sponsoredNote")}</p>
            <div className="grid gap-3 md:grid-cols-3">
              {data.sponsored.map((s) => (
                <Link key={s.address} href={`/app/launchpad/curves/${s.address}`} className="flex items-center justify-between rounded-xl border border-border p-3 hover:border-border-strong">
                  <span className="truncate">{s.tokenName ?? shortAddress(s.mint)} <span className="text-fg-subtle">{s.tokenSymbol}</span></span>
                  <Badge tone="signal">{t("rank.sponsored")}</Badge>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {error ? <ErrorState message={error.message} onRetry={refresh} /> : loading && !data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-44" />)}</div>
      ) : !data?.items.length ? (
        <EmptyState icon={<TrendingUp className="size-5" />} title={t("rank.empty")} description={t("rank.emptyDesc")}
          action={<Button asChild variant="secondary"><Link href="/app/launchpad/curves/new"><Plus /> {t("create.cta")}</Link></Button>} />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.items.map((c, i) => (
              <motion.div key={c.address} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04, duration: 0.35 }}>
                <CurveCard c={c} rank={(data.page - 1) * 24 + i + 1} locale={locale} />
              </motion.div>
            ))}
          </div>
          {data.pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("prev")}</Button>
              <span className="tabular text-fg-muted">{data.page} / {data.pages}</span>
              <Button size="sm" variant="secondary" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>{t("next")}</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function CurveCard({ c, rank, locale }: { c: RankItem; rank: number; locale: string }) {
  const t = useTranslations("curves");
  return (
    <Link href={`/app/launchpad/curves/${c.address}`} className="block h-full" data-testid="curve-card">
      <Card className="h-full transition-colors hover:border-border-strong">
        <CardContent className="grid gap-3 p-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 w-6 text-xs tabular text-fg-subtle">#{rank}</span>
            {tokenPicture(c.imageUrl)
              // eslint-disable-next-line @next/next/no-img-element -- several outside hosts
              ? <img src={tokenPicture(c.imageUrl)!} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-10 rounded-full object-cover" />
              : <span className="grid size-10 place-items-center rounded-full bg-surface-3 text-sm font-semibold">{(c.symbol ?? "?").slice(0, 2)}</span>}
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{c.name ?? shortAddress(c.mint)}</p>
              <p className="text-xs text-fg-subtle">{c.symbol ?? "—"} · <span dir="ltr">{shortAddress(c.address)}</span></p>
            </div>
            <PhaseBadge phase={c.phase} />
          </div>
          {c.phase === "ACTIVE" && (
            <div>
              <div className="mb-1 flex justify-between text-xs text-fg-muted"><span>{t("progress")}</span><span className="tabular">{formatNumber(c.progressBps / 100, locale, { maxFrac: 1 })}%</span></div>
              <Progress value={c.progressBps / 100} />
            </div>
          )}
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div><p className="text-fg-subtle">{t("rank.keys.volumeSol")}</p><p className="tabular">{formatNumber(c.volumeSol, locale, { maxFrac: 3 })} SOL</p></div>
            <div><p className="text-fg-subtle">{t("rank.keys.traders")}</p><p className="tabular">{c.traders}</p></div>
            <div><p className="text-fg-subtle">{t("trades")}</p><p className="tabular">{c.trades}</p></div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="neutral">{c.lpMode === "burn" ? <Flame /> : <Lock />}{t(`lp.${c.lpMode}`)}</Badge>
            {c.protectionActive && <Badge tone="accent"><ShieldCheck />{t("protection.active")}</Badge>}
            {c.projectStatus === "APPROVED" && <Badge tone="positive">{t("reviewedListing")}</Badge>}
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
