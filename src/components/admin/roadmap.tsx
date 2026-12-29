"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ExternalLink, History, Map as MapIcon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { STATUS_META } from "@/components/roadmap/status";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { applyChanges, changeProblem, NEEDS_EVIDENCE, ROADMAP_STATUSES, type RoadmapChange, type RoadmapStatus } from "@/lib/roadmap";
import { cleanSourceUrl } from "@/lib/site-content";
import { safeHref } from "@/lib/utils";
import type { AdminTabProps } from "./shared";

const select = "h-10 w-full min-w-0 rounded-lg border border-border bg-surface px-2 text-sm text-fg";
const NOTE_MIN = 10;

/** Changes the public status of a roadmap item, always with a reason and, for claims of finished work, a link that proves it. */
export function AdminRoadmap({ permissions }: AdminTabProps) {
  const t = useTranslations("admin.roadmap");
  const r = useTranslations("roadmap");
  const locale = useLocale();
  const { data, error, refresh } = useApi<{ changes: RoadmapChange[] }>("/api/admin/roadmap");
  const [key, setKey] = useState("");
  const [to, setTo] = useState<RoadmapStatus | "">("");
  const [note, setNote] = useState("");
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState(false);
  if (error && !data) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-96" />;

  const items = applyChanges(data.changes);
  const item = items.find((i) => i.key === key);
  const link = evidence.trim() ? cleanSourceUrl(evidence) : null;
  const badLink = !!evidence.trim() && !link;
  const problem = item && to ? changeProblem(items, key, to, link) : null;
  const ready = !!item && !!to && !problem && !badLink && note.trim().length >= NOTE_MIN;
  const status = (s: RoadmapStatus) => { const { icon: I, tone } = STATUS_META[s]; return <Badge tone={tone}><I aria-hidden /> {r(`status.${s}`)}</Badge>; };

  async function save() {
    setBusy(true);
    try {
      await api("/api/admin/roadmap", { method: "POST", json: { itemKey: key, toStatus: to, note: note.trim(), evidenceUrl: evidence.trim() || null } });
      toast.success(t("saved"));
      setKey(""); setTo(""); setNote(""); setEvidence("");
      void refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="grid grid-cols-1 gap-6" data-testid="admin-roadmap">
      <Notice tone="warning">{t("rules")}</Notice>
      {permissions.includes("admin.settings.manage") && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><MapIcon className="size-4" /> {t("change")}</CardTitle></CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid min-w-0 gap-1.5 text-sm">{t("item")}
                <select className={select} value={key} onChange={(e) => { setKey(e.target.value); setTo(""); }} data-testid="roadmap-item-select">
                  <option value="">{t("choose")}</option>
                  {items.map((i) => <option key={i.key} value={i.key}>{r(`items.${i.key}.title`)}</option>)}
                </select></label>
              <label className="grid min-w-0 gap-1.5 text-sm">{t("newStatus")}
                <select className={select} value={to} disabled={!item} onChange={(e) => setTo(e.target.value as RoadmapStatus)} data-testid="roadmap-status-select">
                  <option value="">{t("choose")}</option>
                  {ROADMAP_STATUSES.filter((s) => s !== item?.status).map((s) => <option key={s} value={s}>{r(`status.${s}`)}</option>)}
                </select></label>
            </div>
            {item && <p className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">{t("now")} {status(item.status)}</p>}
            <label className="grid gap-1.5 text-sm">{t("note")}
              <Textarea rows={3} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} data-testid="roadmap-note" /></label>
            <label className="grid gap-1.5 text-sm">{to && NEEDS_EVIDENCE.includes(to) ? t("evidenceRequired") : t("evidenceOptional")}
              <Input value={evidence} maxLength={300} dir="ltr" aria-invalid={badLink} onChange={(e) => setEvidence(e.target.value)} placeholder="https://" data-testid="roadmap-evidence" /></label>
            {(badLink || (problem && problem !== "sameStatus" && problem !== "unknownItem")) && <p role="alert" className="text-sm text-negative" data-testid="roadmap-problem">{badLink ? t("badLink") : t(`problem.${problem as "audit" | "evidence"}`)}</p>}
            <StillNeeded items={[[!item, t("item")], [!to, t("newStatus")], [note.trim().length < NOTE_MIN, t("note"), NOTE_MIN]]} />
            <Button className="justify-self-start" loading={busy} disabled={!ready} onClick={save} data-testid="roadmap-save">{t("save")}</Button>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><History className="size-4" /> {t("history")}</CardTitle><Link href="/roadmap" className="text-sm text-accent hover:underline">{t("open")}</Link></CardHeader>
        <CardContent>
          {!data.changes.length ? <EmptyState icon={<History className="size-5" />} title={t("none")} /> : (
            <ul className="divide-y divide-border">
              {data.changes.map((c) => {
                const href = c.evidenceUrl ? safeHref(c.evidenceUrl) : null;
                return (
                  <li key={c.id} className="grid gap-2 py-4 first:pt-0" data-testid="admin-roadmap-change">
                    <p className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">{r.has(`items.${c.itemKey}.title`) ? r(`items.${c.itemKey}.title`) : c.itemKey}</span>{status(c.fromStatus)}<span aria-hidden className="rtl:-scale-x-100">→</span>{status(c.toStatus)}<time className="ms-auto text-xs text-fg-subtle" dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleString(locale)}</time></p>
                    <p className="text-sm text-fg-muted [overflow-wrap:anywhere]" dir="auto">{c.note}</p>
                    {href && <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 justify-self-start text-sm text-accent hover:underline">{r("evidence")} <ExternalLink className="size-3" /></a>}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
