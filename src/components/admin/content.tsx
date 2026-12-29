"use client";
import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Link2, Megaphone, Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Textarea } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import {
  ANNOUNCEMENT_CATEGORIES, ANNOUNCEMENT_STAGES, ANNOUNCEMENT_TOPICS, EXTRA_LINK_HOSTS, EXTRA_LINK_KINDS, cleanExtraLink, cleanSourceUrl,
  type AnnouncementCategory, type AnnouncementStage, type AnnouncementState, type AnnouncementTopic, type ExtraLinks,
} from "@/lib/site-content";
import type { AdminTabProps } from "./shared";

type Row = { id: string; topic: AnnouncementTopic; category: AnnouncementCategory; stage: AnnouncementStage | null; title: string; body: string; sourceUrl: string | null; state: AnnouncementState; publishedAt: string | null };
type Form = { topic: AnnouncementTopic; category: AnnouncementCategory; stage: AnnouncementStage | ""; title: string; body: string; sourceUrl: string };
const EMPTY: Form = { topic: "platform", category: "development", stage: "", title: "", body: "", sourceUrl: "" };
const select = "h-10 rounded-lg border border-border bg-surface px-2 text-sm text-fg";

/** Announcements and extra community links. Every change is written to the audit log. */
export function AdminContent({ permissions }: AdminTabProps) {
  const canManage = permissions.includes("admin.settings.manage");
  return <div className="grid gap-8"><Announcements canManage={canManage} /><CommunityLinks canManage={canManage} /></div>;
}

function Announcements({ canManage }: { canManage: boolean }) {
  const t = useTranslations("admin.content");
  const o = useTranslations("official");
  const locale = useLocale();
  const list = useApi<{ announcements: Row[] }>("/api/admin/announcements");
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  /** A new announcement half written before "Edit" was pressed on another; it comes back afterwards (BUG-114). */
  const [draft, setDraft] = useState<Form>(EMPTY);
  const formRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const badSource = !!form.sourceUrl.trim() && !cleanSourceUrl(form.sourceUrl);
  const ready = form.title.trim().length >= 3 && form.body.trim().length >= 3 && !badSource;

  const leaveForm = () => { setForm(editing ? draft : EMPTY); setDraft(EMPTY); setEditing(null); };
  function edit(a: Row) {
    if (!editing) setDraft(form);
    setEditing(a.id);
    setForm({ topic: a.topic, category: a.category, stage: a.stage ?? "", title: a.title, body: a.body, sourceUrl: a.sourceUrl ?? "" });
    // The form is above the list, often out of sight.
    formRef.current?.scrollIntoView({ block: "start" });
    formRef.current?.querySelector("input")?.focus({ preventScroll: true });
  }
  async function run(call: () => Promise<unknown>, usesForm: boolean) {
    setBusy(true);
    try { await call(); toast.success(t("saved")); if (usesForm) leaveForm(); list.refresh(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  const body = () => ({ ...form, stage: form.stage || null, sourceUrl: form.sourceUrl.trim() || null });
  const save = (state: AnnouncementState) => run(() => (editing
    ? api(`/api/admin/announcements/${editing}`, { method: "PATCH", json: { ...body(), state } })
    : api("/api/admin/announcements", { method: "POST", json: { ...body(), state } })), true);
  const setState = (a: Row, state: AnnouncementState) => run(() => api(`/api/admin/announcements/${a.id}`, { method: "PATCH", json: { state } }), a.id === editing);
  const pick = <K extends "topic" | "category" | "stage">(k: K, label: string, options: readonly string[], text: (v: string) => string, none?: string) => (
    <label className="grid gap-1 text-xs text-fg-muted">{label}
      <select className={select} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })}>{none && <option value="">{none}</option>}{options.map((v) => <option key={v} value={v}>{text(v)}</option>)}</select></label>
  );

  return (
    <section className="grid gap-4" data-testid="admin-announcements">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Megaphone className="size-4" /> {o("newsTitle")}</h2>
      <Notice tone="warning">{t("publicNote")}</Notice>
      {canManage && (
        <Card ref={formRef} className="scroll-mt-24" data-testid="announcement-form">
          <CardHeader><CardTitle className="flex items-center gap-2"><Plus className="size-4" /> {editing ? t("edit") : t("newTitle")}</CardTitle></CardHeader>
          <CardContent className="grid gap-3">
            <div className="flex flex-wrap gap-3">
              {pick("topic", t("topic"), ANNOUNCEMENT_TOPICS, (v) => t(`topics.${v}` as "topics.platform"))}
              {pick("category", t("category"), ANNOUNCEMENT_CATEGORIES, (v) => o(`category.${v}` as "category.launch"))}
              {pick("stage", t("stage"), ANNOUNCEMENT_STAGES, (v) => o(`stage.${v}` as "stage.planned"), t("noStage"))}
            </div>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={140} placeholder={t("title")} aria-label={t("title")} data-testid="announcement-title" />
            <Textarea rows={5} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} maxLength={4000} placeholder={t("text")} aria-label={t("text")} data-testid="announcement-body" />
            <Input value={form.sourceUrl} onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })} maxLength={300} placeholder={t("source")} aria-label={t("source")} aria-invalid={badSource} dir="ltr" />
            {badSource && <p className="text-xs text-negative">{t("badLink")}</p>}
            <StillNeeded items={[[form.title.trim().length < 3, t("title"), 3], [form.body.trim().length < 3, t("text"), 3]]} />
            <div className="flex flex-wrap gap-2">
              <Button loading={busy} disabled={!ready} onClick={() => save("published")} data-testid="announcement-publish">{t("publish")}</Button>
              <Button variant="secondary" disabled={!ready || busy} onClick={() => save("draft")}>{t("saveDraft")}</Button>
              {editing && <Button variant="ghost" disabled={busy} onClick={leaveForm}>{t("cancel")}</Button>}
            </div>
          </CardContent>
        </Card>
      )}
      {list.error && !list.data ? <ErrorState message={list.error.message} onRetry={list.refresh} /> : !list.data ? <Skeleton className="h-32" />
        : !list.data.announcements.length ? <EmptyState icon={<Megaphone className="size-5" />} title={o("noNews")} />
        : list.data.announcements.map((a) => (
          <Card key={a.id} data-testid="admin-announcement"><CardContent className="grid gap-2 p-4">
            <div className="flex flex-wrap items-center gap-2"><Badge tone={a.state === "published" ? "positive" : a.state === "draft" ? "warning" : "neutral"}>{t(`state.${a.state}`)}</Badge><Badge>{t(`topics.${a.topic}`)}</Badge><Badge>{o(`category.${a.category}`)}</Badge>
              {a.publishedAt && <span className="ms-auto text-xs text-fg-subtle">{new Date(a.publishedAt).toLocaleString(locale)}</span>}</div>
            <p className="font-medium [overflow-wrap:anywhere]" dir="auto">{a.title}</p>
            <p className="line-clamp-3 whitespace-pre-line text-sm text-fg-muted [overflow-wrap:anywhere]" dir="auto">{a.body}</p>
            {canManage && <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => edit(a)}>{t("edit")}</Button>
              {a.state !== "published" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => setState(a, "published")}>{t("publish")}</Button>}
              {a.state === "published" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setState(a, "archived")}>{t("archive")}</Button>}
            </div>}
          </CardContent></Card>
        ))}
    </section>
  );
}

function CommunityLinks({ canManage }: { canManage: boolean }) {
  const t = useTranslations("admin.content");
  const o = useTranslations("official");
  const { data, error, refresh } = useApi<{ links: ExtraLinks }>("/api/admin/community-links");
  const [edits, setEdits] = useState<ExtraLinks>({});
  const [busy, setBusy] = useState(false);
  if (error && !data) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-40" />;
  const value = (k: (typeof EXTRA_LINK_KINDS)[number]) => edits[k] ?? data.links[k] ?? "";
  const bad = EXTRA_LINK_KINDS.filter((k) => value(k).trim() && !cleanExtraLink(k, value(k)));
  async function save() {
    setBusy(true);
    try {
      await api("/api/admin/community-links", { method: "PUT", json: Object.fromEntries(EXTRA_LINK_KINDS.flatMap((k) => (value(k).trim() ? [[k, value(k).trim()]] : []))) });
      toast.success(t("saved")); setEdits({}); refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="grid gap-4" data-testid="admin-links">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Link2 className="size-4" /> {t("linksTitle")}</h2>
      <p className="text-sm text-fg-muted">{t("linksNote")}</p>
      <Card><CardContent className="grid gap-4 sm:grid-cols-2">
        {EXTRA_LINK_KINDS.map((k) => (
          <label key={k} className="grid content-start gap-1.5 text-sm">{o(`links.${k}`)}
            <Input value={value(k)} disabled={!canManage} onChange={(e) => setEdits({ ...edits, [k]: e.target.value })} placeholder={`https://${EXTRA_LINK_HOSTS[k][0]}/…`} aria-invalid={bad.includes(k)} dir="ltr" data-testid={`link-${k}`} />
            {bad.includes(k) && <span className="text-xs text-negative">{t("badHost", { hosts: EXTRA_LINK_HOSTS[k].join(", ") })}</span>}
          </label>
        ))}
        {canManage && <Button className="justify-self-start sm:col-span-2" loading={busy} disabled={!!bad.length || !Object.keys(edits).length} onClick={save} data-testid="links-save">{t("saveLinks")}</Button>}
      </CardContent></Card>
    </section>
  );
}
