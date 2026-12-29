"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { CheckCircle2, MessageSquarePlus, Plus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Textarea } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import type { AdminTabProps } from "./shared";

const SEVERITIES = ["minor", "major", "critical"] as const;
const STATUSES = ["investigating", "identified", "monitoring", "resolved"] as const;
const COMPONENTS = ["web", "api", "database", "rpc", "launchpad", "trading", "token-creator", "vaults", "copy-trading", "notifications"] as const;
type Incident = { id: string; title: string; severity: (typeof SEVERITIES)[number]; status: (typeof STATUSES)[number]; components: string[]; startedAt: string; resolvedAt: string | null; updates: { id: string; status: string; message: string; createdAt: string }[] };
const select = "h-10 rounded-lg border border-border bg-surface px-2 text-sm text-fg";

/** Public incident history, written here. Everything published appears on /security, so no secrets or personal data. */
export function AdminIncidents({ permissions }: AdminTabProps) {
  const t = useTranslations("admin.incidents");
  const s = useTranslations("securityCenter");
  const locale = useLocale();
  const canManage = permissions.includes("admin.settings.manage");
  const list = useApi<{ incidents: Incident[] }>("/api/admin/incidents");
  const [form, setForm] = useState({ title: "", severity: "minor" as Incident["severity"], status: "investigating" as Incident["status"], components: [] as string[], message: "" });
  const [upd, setUpd] = useState<Record<string, { status: Incident["status"]; message: string }>>({});
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      await api("/api/admin/incidents", { method: "POST", json: form });
      toast.success(t("created"));
      setForm({ title: "", severity: "minor", status: "investigating", components: [], message: "" });
      list.refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  async function addUpdate(i: Incident) {
    const u = upd[i.id];
    if (!u) return;
    setBusy(true);
    try {
      await api(`/api/admin/incidents/${i.id}/updates`, { method: "POST", json: u });
      toast.success(t("updated"));
      setUpd((m) => { const n = { ...m }; delete n[i.id]; return n; });
      list.refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="grid gap-4" data-testid="admin-incidents">
      <Notice tone="warning">{t("publicNote")}</Notice>
      {canManage && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Plus className="size-4" /> {t("newTitle")}</CardTitle></CardHeader>
          <CardContent className="grid gap-3">
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={140} placeholder={t("titlePh")} aria-label={t("titleLabel")} data-testid="incident-title" />
            <div className="flex flex-wrap gap-3">
              <label className="grid gap-1 text-xs text-fg-muted">{t("severity")}
                <select className={select} value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as Incident["severity"] })}>{SEVERITIES.map((v) => <option key={v} value={v}>{s(`severity.${v}`)}</option>)}</select></label>
              <label className="grid gap-1 text-xs text-fg-muted">{t("status")}
                <select className={select} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Incident["status"] })}>{STATUSES.map((v) => <option key={v} value={v}>{s(`status.${v}`)}</option>)}</select></label>
            </div>
            <fieldset className="flex flex-wrap gap-2"><legend className="mb-1 text-xs text-fg-muted">{t("components")}</legend>
              {COMPONENTS.map((c) => {
                const on = form.components.includes(c);
                return <button type="button" key={c} aria-pressed={on} onClick={() => setForm({ ...form, components: on ? form.components.filter((x) => x !== c) : [...form.components, c] })}
                  className={`min-h-9 rounded-lg border px-3 text-xs ${on ? "border-accent bg-accent/10 text-fg" : "border-border text-fg-muted"}`} dir="ltr">{c}</button>;
              })}
            </fieldset>
            <Textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} maxLength={2000} placeholder={t("messagePh")} aria-label={t("message")} data-testid="incident-message" />
            <StillNeeded items={[[form.title.trim().length < 3, t("titleLabel"), 3], [!form.components.length, t("components")], [form.message.trim().length < 3, t("message"), 3]]} />
            <Button className="justify-self-start" loading={busy} disabled={form.title.trim().length < 3 || form.message.trim().length < 3 || !form.components.length} onClick={create} data-testid="incident-create">{t("publish")}</Button>
          </CardContent>
        </Card>
      )}

      {list.error ? <ErrorState message={list.error.message} onRetry={list.refresh} /> : !list.data ? <Skeleton className="h-40" />
        : !list.data.incidents.length ? <EmptyState icon={<CheckCircle2 className="size-5" />} title={t("none")} />
        : list.data.incidents.map((i) => (
          <Card key={i.id} data-testid="admin-incident">
            <CardContent className="grid gap-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{i.title}</p>
                <span className="flex gap-1.5"><Badge tone={i.severity === "minor" ? "warning" : "negative"}>{s(`severity.${i.severity}`)}</Badge><Badge tone={i.status === "resolved" ? "positive" : "warning"}>{s(`status.${i.status}`)}</Badge></span>
              </div>
              <ol className="grid gap-1.5 border-s border-border ps-3 text-sm">
                {i.updates.map((u) => <li key={u.id}><span className="text-xs text-fg-muted">{s(`status.${u.status}`)} · {new Date(u.createdAt).toLocaleString(locale)}</span><p className="whitespace-pre-line">{u.message}</p></li>)}
              </ol>
              {canManage && (upd[i.id] ? (
                <div className="grid gap-2">
                  <select className={`${select} justify-self-start`} aria-label={t("status")} value={upd[i.id].status} onChange={(e) => setUpd({ ...upd, [i.id]: { ...upd[i.id], status: e.target.value as Incident["status"] } })}>{STATUSES.map((v) => <option key={v} value={v}>{s(`status.${v}`)}</option>)}</select>
                  <Textarea value={upd[i.id].message} onChange={(e) => setUpd({ ...upd, [i.id]: { ...upd[i.id], message: e.target.value } })} maxLength={2000} aria-label={t("message")} placeholder={t("messagePh")} />
                  <div className="flex gap-2"><Button size="sm" loading={busy} disabled={upd[i.id].message.trim().length < 3} onClick={() => addUpdate(i)}>{t("post")}</Button>
                    <Button size="sm" variant="secondary" onClick={() => setUpd((m) => { const n = { ...m }; delete n[i.id]; return n; })}>{t("cancel")}</Button></div>
                </div>
              ) : <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => setUpd({ ...upd, [i.id]: { status: i.status, message: "" } })}><MessageSquarePlus /> {t("addUpdate")}</Button>)}
            </CardContent>
          </Card>
        ))}
    </div>
  );
}
