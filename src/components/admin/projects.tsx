"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FolderKanban } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton, Tabs, TabsList, TabsTrigger } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { timeAgo } from "@/lib/utils";
import { Pager, usePageInRange, th, td } from "./shared";

type Row = { id: string; slug: string; name: string; tokenSymbol: string; network: string; status: string; featured: boolean; updatedAt: string; owner: { id: string; profile: { displayName: string | null } | null; wallets: { address: string }[] } };
const STATUSES = ["PENDING_REVIEW", "APPROVED", "REJECTED", "SUSPENDED", "DRAFT"] as const;

export function AdminProjects() {
  const t = useTranslations("admin");
  const tl = useTranslations("launchpad");
  const locale = useLocale();
  const [status, setStatus] = useState<string>("PENDING_REVIEW");
  const [page, setPage] = useState(1);
  const { data, error, refresh } = useApi<{ items: Row[]; total: number; counts: Record<string, number> }>(`/api/admin/projects?status=${status}&page=${page}`);
  usePageInRange(page, data, setPage);
  return (
    <Card>
      <div className="border-b border-border p-4">
        <Tabs value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
          <TabsList className="flex-wrap">{STATUSES.map((s) => <TabsTrigger key={s} value={s}>{tl(`status.${s}`)}{data?.counts[s] ? <span className="tabular text-fg-subtle">{data.counts[s]}</span> : null}</TabsTrigger>)}</TabsList>
        </Tabs>
      </div>
      {error ? <div className="p-5"><ErrorState message={error.message} onRetry={refresh} /></div> : !data ? <div className="p-5"><Skeleton className="h-40" /></div> : !data.items.length ? <div className="p-5"><EmptyState icon={<FolderKanban className="size-5" />} title={t("none")} /></div> : (
        <>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="border-b border-border"><th className={th}>{t("projects.project")}</th><th className={th}>{t("projects.owner")}</th><th className={th}>{t("projects.network")}</th><th className={th}>{t("projects.updated")}</th></tr></thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.id} className="border-b border-border/60 last:border-0">
                  <td className={td}><Link href={`/app/launchpad/${p.slug}`} className="font-medium hover:text-accent">{p.name}</Link> <span className="text-xs text-fg-muted">${p.tokenSymbol}</span>{p.featured && <Badge tone="accent" className="ms-2">{tl("featured")}</Badge>}</td>
                  <td className={`${td} text-xs`}>{p.owner.profile?.displayName ?? (p.owner.wallets[0] ? `${p.owner.wallets[0].address.slice(0, 4)}…${p.owner.wallets[0].address.slice(-4)}` : p.owner.id)}</td>
                  <td className={`${td} capitalize`}>{p.network}</td>
                  <td className={`${td} text-xs text-fg-muted`}>{timeAgo(p.updatedAt, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <Pager page={page} total={data.total} pageSize={25} onPage={setPage} />
        </>
      )}
    </Card>
  );
}
