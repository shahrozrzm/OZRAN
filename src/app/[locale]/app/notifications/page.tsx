"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Bell, CheckCheck } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { RequireAuth } from "@/components/auth/require-auth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton, Tabs, TabsList, TabsTrigger } from "@/components/ui/misc";
import { NotificationText, type NotificationRow } from "@/components/notifications/notification-text";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { attempt } from "@/lib/client/attempt";
import { formatNumber, timeAgo } from "@/lib/utils";

function List() {
  const t = useTranslations("notifications");
  const locale = useLocale();
  const [filter, setFilter] = useState("all");
  const { data, error, loading, refresh } = useApi<{ items: NotificationRow[]; unread: number }>(`/api/notifications?limit=100${filter === "unread" ? "&unread=true" : ""}`);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={filter} onValueChange={setFilter}>
          <TabsList><TabsTrigger value="all">{t("filterAll")}</TabsTrigger><TabsTrigger value="unread">{t("filterUnread")}{data?.unread ? ` · ${formatNumber(data.unread, locale)}` : ""}</TabsTrigger></TabsList>
        </Tabs>
        <Button variant="secondary" size="sm" disabled={!data?.unread} onClick={() => attempt(async () => { await api("/api/notifications", { method: "PATCH", json: { all: true } }); void refresh(); })}>
          <CheckCheck /> {t("markAllRead")}
        </Button>
      </div>
      {error ? <ErrorState message={error.message} onRetry={refresh} /> : loading && !data ? <Skeleton className="h-64" /> : !data?.items.length ? (
        <EmptyState icon={<Bell className="size-5" />} title={t("empty")} description={t("emptyDesc")} />
      ) : (
        <Card className="divide-y divide-border">
          {data.items.map((n) => (
            <div key={n.id} className="flex gap-4 p-4 sm:p-5">
              <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.readAt ? "bg-surface-3" : "bg-accent"}`} />
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex flex-wrap items-center gap-2"><Badge tone={n.type === "SECURITY_ALERT" ? "warning" : n.type === "TX_FAILED" ? "negative" : "neutral"}>{t(`types.${n.type}`)}</Badge><span className="text-xs text-fg-subtle">{timeAgo(n.createdAt, locale)}</span></div>
                <NotificationText n={n} />
              </div>
              {n.href && <Link href={n.href} className="self-center text-xs text-accent hover:underline">→</Link>}
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

export default function NotificationsPage() {
  const t = useTranslations("notifications");
  const n = useTranslations("nav");
  return (
    <>
      <PageHeader eyebrow={n("settings")} title={t("title")} description={t("page.description")} />
      <RequireAuth><List /></RequireAuth>
    </>
  );
}
