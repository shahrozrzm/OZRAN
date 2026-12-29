"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ExternalLink, Flag } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { TokenIcon } from "@/components/market/token-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { api } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-fetch";
import { REPORT_STATUSES, type ReportAction, type ReportStatus, type ReportTarget } from "@/lib/content-reports";
import { safeHref, timeAgo } from "@/lib/utils";
import { Pager, usePageInRange, type AdminTabProps } from "./shared";

type Item = {
  id: string; targetType: ReportTarget; network: string | null; reason: "scam"; details: string | null; status: ReportStatus; decision: string | null; createdAt: string; reporter: string | null; undoUntil: string | null;
  target: { name: string; symbol: string | null; href: string; image: string | null; text: string | null; link: string | null; off: boolean } | null;
};
type Res = { items: Item[]; total: number; page: number; pageSize: number; counts: Partial<Record<ReportStatus, number>> };

/** What visitors reported. Reading needs admin.projects.view, deciding admin.projects.moderate; the server checks both. */
export function AdminReported({ permissions }: AdminTabProps) {
  const t = useTranslations("admin.reported");
  const r = useTranslations("report.reasons");
  const a = useTranslations("admin");
  const tc = useTranslations("common");
  const locale = useLocale();
  const canAct = permissions.includes("admin.projects.moderate");
  const [status, setStatus] = useState<ReportStatus>("open");
  const [page, setPage] = useState(1);
  const [ask, setAsk] = useState<{ item: Item; action: ReportAction } | null>(null);
  const { data, error, refresh } = useApi<Res>(`/api/admin/content-reports?status=${status}&page=${page}`);
  usePageInRange(page, data, setPage);
  return (
    <div className="grid grid-cols-1 gap-4" data-testid="admin-reported">
      <Notice tone="neutral">{t("note")}</Notice>
      <div className="flex w-fit flex-wrap gap-1 rounded-xl border border-border p-1">
        {REPORT_STATUSES.map((s) => <button key={s} type="button" aria-pressed={s === status} onClick={() => { setStatus(s); setPage(1); }} className={`rounded-lg px-3 py-1.5 text-sm ${s === status ? "bg-surface-3 text-fg" : "text-fg-muted"}`}>{t(`status.${s}`)}{data?.counts[s] ? ` (${data.counts[s]})` : ""}</button>)}
      </div>
      {error ? <ErrorState message={error.message} onRetry={refresh} /> : !data ? <Skeleton className="h-48" /> : !data.items.length ? <EmptyState icon={<Flag className="size-5" />} title={a("none")} /> : (
        <Card className="overflow-hidden">
          <ul>{data.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-start gap-4 border-b border-border/60 p-5 last:border-0" data-testid="reported-row">
              <TokenIcon reviewed={i.targetType === "project"} src={i.target?.image} symbol={i.target?.symbol ?? "?"} size={44} />
              <div className="grid min-w-52 flex-1 gap-2 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  {i.target ? <Link href={i.target.href} className="font-medium [overflow-wrap:anywhere] hover:text-accent">{i.target.name} {i.target.symbol && <span className="text-fg-muted">{i.target.symbol}</span>}</Link> : <span className="text-fg-muted">{t("gone")}</span>}
                  <Badge>{t(`type.${i.targetType}`)}</Badge><Badge tone={i.network === "mainnet" ? "warning" : "neutral"}>{tc(i.network === "mainnet" ? "mainnet" : "devnet")}</Badge>
                  {i.target?.off && <Badge tone="warning">{t("off")}</Badge>}
                </p>
                <p><span className="font-medium">{r(i.reason)}</span> <span className="text-xs text-fg-subtle">{t("by", { name: i.reporter ? `\u2068${i.reporter}\u2069` : t("visitor"), time: timeAgo(i.createdAt, locale) })}</span></p>
                {i.details && <p className="max-w-prose whitespace-pre-line rounded-lg bg-surface-2/60 p-3 [overflow-wrap:anywhere]" dir="auto">{i.details}</p>}
                {i.target?.text && <p className="line-clamp-3 max-w-prose text-xs text-fg-muted [overflow-wrap:anywhere]" dir="auto">{i.target.text}</p>}
                {i.target?.link && safeHref(i.target.link) && <a href={safeHref(i.target.link)!} target="_blank" rel="noopener noreferrer nofollow" className="flex w-fit items-center gap-1 text-xs text-fg-muted [overflow-wrap:anywhere] hover:text-accent" dir="ltr"><ExternalLink className="size-3 shrink-0" />{i.target.link}</a>}
                {i.decision && <p className="text-xs text-fg-muted">{t("decision", { text: i.decision })}</p>}
                {i.undoUntil && <p className="text-xs text-fg-subtle">{t("undoUntil", { date: new Date(i.undoUntil).toLocaleDateString(locale) })}</p>}
              </div>
              {canAct && <span className="flex flex-wrap gap-2">
                {i.status === "open" && i.target && <Button size="sm" variant="danger" onClick={() => setAsk({ item: i, action: "remove" })} data-testid="reported-remove">{t("remove")}</Button>}
                {i.status === "open" && <Button size="sm" variant="secondary" onClick={() => setAsk({ item: i, action: "reject" })} data-testid="reported-reject">{t("reject")}</Button>}
                {i.undoUntil && i.target && <Button size="sm" variant="secondary" onClick={() => setAsk({ item: i, action: "restore" })} data-testid="reported-restore">{t("restore")}</Button>}
              </span>}
            </li>
          ))}</ul>
          <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </Card>
      )}
      <Dialog open={!!ask} onOpenChange={(o) => { if (!o) setAsk(null); }}>{ask && <Decide key={ask.item.id + ask.action} {...ask} onDone={() => { setAsk(null); refresh(); }} />}</Dialog>
    </div>
  );
}

function Decide({ item, action, onDone }: { item: Item; action: ReportAction; onDone: () => void }) {
  const t = useTranslations("admin.reported");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(`/api/admin/content-reports/${item.id}`, { method: "PATCH", json: { action, note: note.trim() } });
      toast.success(t("done"));
      onDone();
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  }
  return (
    <DialogContent title={`${t(action)}: ${item.target?.name ?? ""}`} description={t(`hint.${action === "remove" ? item.targetType : action}`)}>
      <div className="grid gap-4">
        <label className="grid gap-1.5 text-sm">{t("reason")}<Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} data-testid="reported-note" /></label>
        <StillNeeded items={[[note.trim().length < 10, t("reason"), 10]]} />
        <Button variant={action === "remove" ? "danger" : "secondary"} disabled={note.trim().length < 10} loading={busy} onClick={save} data-testid="reported-confirm">{t(action)}</Button>
      </div>
    </DialogContent>
  );
}
