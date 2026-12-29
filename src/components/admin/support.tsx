"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { LifeBuoy } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { TicketList, TicketThread } from "@/components/support/support";
import { Pager, usePageInRange, type AdminTabProps } from "./shared";

const STATUSES = ["open", "waiting_user", "resolved", "closed"] as const;

/** Staff support queue. Reading needs admin.users.view; replying and changing status need admin.support.manage (or admin.users.manage). */
export function AdminSupport({ permissions }: AdminTabProps) {
  const t = useTranslations("support");
  const sp = useSearchParams();
  const router = useRouter();
  const ticket = sp.get("ticket");
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("open");
  const [page, setPage] = useState(1);
  const { data, error, refresh } = useApi<{ items: { id: string; number: number; subject: string; category: string; status: string; priority: string; lastMessageAt: string }[]; total: number; page: number; pageSize: number; counts: Record<string, number> }>(ticket ? null : `/api/admin/support?status=${status}&page=${page}`);
  usePageInRange(page, data, setPage);

  if (ticket) return <TicketThread id={ticket} canAct={permissions.includes("admin.support.manage") || permissions.includes("admin.users.manage")} canRefund={permissions.includes("admin.fees.manage")} onBack={() => router.push("/app/admin?tab=support")} />;
  return (
    <div className="grid gap-4" data-testid="admin-support">
      <div className="flex w-fit flex-wrap gap-1 rounded-xl border border-border p-1">
        {STATUSES.map((s) => <button key={s} aria-pressed={s === status} onClick={() => { setStatus(s); setPage(1); }} className={`rounded-lg px-3 py-1.5 text-sm ${s === status ? "bg-surface-3 text-fg" : "text-fg-muted"}`}>{t(`status.${s}`)}{data?.counts[s] ? ` (${data.counts[s]})` : ""}</button>)}
      </div>
      {error ? <ErrorState message={error.message} onRetry={refresh} /> : !data ? <Skeleton className="h-48" /> : !data.items.length ? <EmptyState icon={<LifeBuoy className="size-5" />} title={t("queueEmpty")} /> : (
        <Card>
          <TicketList items={data.items} hrefBase="/app/admin?tab=support" />
          <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </Card>
      )}
    </div>
  );
}
