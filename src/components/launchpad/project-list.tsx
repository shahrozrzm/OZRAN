"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Plus, Rocket, Search, TrendingUp } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { formatNumber } from "@/lib/utils";
import { useApi } from "@/lib/client/use-fetch";
import { ProjectCard } from "./project-card";
import { LaunchpadHero } from "./launchpad-hero";
import { motion } from "motion/react";
import type { ProjectView } from "./types";

export function ProjectList() {
  const t = useTranslations("launchpad");
  const locale = useLocale();
  const n = useTranslations("nav");
  const [q, setQ] = useState("");
  const [network, setNetwork] = useState("");
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({ page: String(page), ...(q.trim() ? { q: q.trim() } : {}), ...(network ? { network } : {}) });
  const { data, error, loading, refresh } = useApi<{ items: ProjectView[]; total: number; page: number }>(`/api/projects?${qs}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / 24)) : 1;
  return (
    <div className="grid gap-5">
      <LaunchpadHero />
      <Notice tone="signal" title={t("noSalesTitle")}>{t("noSales")}</Notice>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
          <Input aria-label={t("search")} placeholder={t("search")} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="ps-9" />
        </div>
        <Select aria-label={t("network")} value={network} onChange={(e) => { setNetwork(e.target.value); setPage(1); }} className="w-40">
          <option value="">{t("allNetworks")}</option><option value="mainnet">Mainnet</option><option value="devnet">Devnet</option>
        </Select>
        <Button asChild variant="secondary"><Link href="/app/launchpad/curves"><TrendingUp /> {n("bondingCurves")}</Link></Button>
        <Button asChild variant="metal"><Link href="/app/launchpad/new"><Plus /> {t("submit")}</Link></Button>
      </div>
      {error ? <ErrorState message={error.message} onRetry={refresh} /> : loading && !data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-56" />)}</div>
      ) : !data?.items.length ? (
        <EmptyState icon={<Rocket className="size-5" />} title={q || network ? t("noMatches") : t("emptyDirectory")} description={t("emptyDirectoryDesc")} />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{data.items.map((p, i) => (
            <motion.div key={p.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.05, duration: 0.4 }}><ProjectCard p={p} /></motion.div>
          ))}</div>
          {pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("prev")}</Button>
              <span className="tabular text-fg-muted">{formatNumber(page, locale)} / {formatNumber(pages, locale)}</span>
              <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t("next")}</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
