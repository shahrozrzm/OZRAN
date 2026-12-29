"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { CheckCircle2, RotateCcw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { formatNumber } from "@/lib/utils";
import { Pager, usePageInRange, type AdminTabProps } from "./shared";

type Item = { id: string; source: "server" | "client" | "csp"; message: string; stack: string | null; path: string | null; count: number; firstSeen: string; lastSeen: string; resolvedAt: string | null };

export function AdminErrors(_props: AdminTabProps) {
  void _props;
  const t = useTranslations("admin.errors");
  const locale = useLocale();
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, refresh } = useApi<{ items: Item[]; total: number; page: number; pageSize: number; open24h: number }>(`/api/admin/errors?status=${status}&page=${page}`);
  usePageInRange(page, data, setPage);
  async function toggle(i: Item) {
    try { await api(`/api/admin/errors/${i.id}`, { method: "PATCH", json: { resolved: !i.resolvedAt } }); toast.success(i.resolvedAt ? t("reopened") : t("resolvedToast")); refresh(); }
    catch (e) { toast.error((e as Error).message); }
  }
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-xl border border-border p-1">
          {(["open", "resolved"] as const).map((s) => <button key={s} aria-pressed={s === status} onClick={() => { setStatus(s); setPage(1); }} className={`rounded-lg px-3 py-1.5 text-sm ${s === status ? "bg-surface-3 text-fg" : "text-fg-muted"}`}>{t(s)}</button>)}
        </div>
        {data && <span className="text-sm text-fg-muted">{t("last24h", { n: data.open24h })}</span>}
      </div>
      <Notice tone="neutral">{t("note")}</Notice>
      {!data ? <Skeleton className="h-48" /> : !data.items.length ? <EmptyState icon={<CheckCircle2 className="size-5" />} title={status === "open" ? t("none") : t("noneResolved")} /> : (
        <Card>
          <ul className="divide-y divide-border">
            {data.items.map((i) => (
              <li key={i.id} className="px-5 py-4">
                <div className="flex flex-wrap items-start gap-3">
                  <Badge tone={i.source === "server" ? "negative" : i.source === "csp" ? "neutral" : "warning"}>{t(`source.${i.source}`)}</Badge>
                  <button type="button" className="min-w-0 flex-1 text-start" disabled={!i.stack} aria-expanded={i.stack ? open === i.id : undefined} onClick={() => setOpen(open === i.id ? null : i.id)}>
                    <p className="font-mono text-sm [overflow-wrap:anywhere]" dir="ltr">{i.message}</p>
                    <p className="mt-1 text-xs text-fg-subtle [overflow-wrap:anywhere]">{i.path ?? "—"} · {t("times", { n: formatNumber(i.count, locale) })} · {t("lastSeen", { date: new Date(i.lastSeen).toLocaleString(locale) })}</p>
                  </button>
                  <Button size="sm" variant="secondary" onClick={() => toggle(i)}>{i.resolvedAt ? <><RotateCcw /> {t("reopen")}</> : <><CheckCircle2 /> {t("resolve")}</>}</Button>
                </div>
                {open === i.id && i.stack && <CardContent className="mt-3 overflow-x-auto rounded-xl bg-surface-2 p-3"><pre className="whitespace-pre text-[11px] leading-relaxed text-fg-muted" dir="ltr">{i.stack}</pre></CardContent>}
              </li>
            ))}
          </ul>
          <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </Card>
      )}
    </div>
  );
}
