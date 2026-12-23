"use client";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink, Megaphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { safeHref } from "@/lib/utils";
import type { AnnouncementTopic, PublicAnnouncement } from "@/lib/site-content";

/** Announcements published by administrators, newest first. Text is shown as written, in the language it was written in. */
export function Announcements({ topic, limit = 6, hideEmpty }: { topic?: AnnouncementTopic; limit?: number; hideEmpty?: boolean }) {
  const t = useTranslations("official");
  const locale = useLocale();
  const { data, error, refresh } = useApi<{ announcements: PublicAnnouncement[] }>(`/api/platform/announcements${topic ? `?topic=${topic}` : ""}`);
  if (hideEmpty && !data?.announcements.length) return null;
  if (error && !data) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-32" />;
  if (!data.announcements.length) return <EmptyState icon={<Megaphone className="size-5" />} title={t("noNews")} description={t("noNewsBody")} />;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  return (
    <ul className="grid gap-4 md:grid-cols-2" data-testid="announcements">
      {data.announcements.slice(0, limit).map((a) => {
        const source = a.sourceUrl ? safeHref(a.sourceUrl) : null;
        return (
          <li key={a.id} className="card flex flex-col p-5">
            <p className="flex flex-wrap items-center gap-2"><Badge tone="accent">{t(`category.${a.category}`)}</Badge>{a.stage && <Badge tone={a.stage === "completed" ? "positive" : a.stage === "inProgress" ? "warning" : "neutral"}>{t(`stage.${a.stage}`)}</Badge>}
              <time dateTime={a.publishedAt} className="ms-auto text-xs text-fg-subtle">{date.format(new Date(a.publishedAt))}</time></p>
            <h3 className="mt-3 font-display text-lg font-semibold [overflow-wrap:anywhere]" dir="auto">{a.title}</h3>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-fg-muted [overflow-wrap:anywhere]" dir="auto">{a.body}</p>
            {source && <a href={source} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-1 self-start text-sm text-accent hover:underline">{t("source")} <ExternalLink className="size-3.5" /></a>}
          </li>
        );
      })}
    </ul>
  );
}
