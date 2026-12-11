"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowLeft, LifeBuoy, Lock, Plus, Send, ShieldAlert } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/utils";

export const CATEGORIES = ["account", "wallet", "trading", "token", "launchpad", "copy", "fees", "security", "other"] as const;
type TicketRow = { id: string; number: number; subject: string; category: string; status: string; priority?: string; lastMessageAt: string };
type Msg = { id: string; body: string; fromStaff: boolean; internal: boolean; createdAt: string };
type Thread = { ticket: TicketRow & { userId: string; priority: string }; messages: Msg[]; owner: { id: string; username: string | null; status: string; wallets: { address: string }[] } | null; staff: boolean };
const STATUS_TONE: Record<string, "accent" | "warning" | "positive" | "neutral"> = { open: "accent", waiting_user: "warning", resolved: "positive", closed: "neutral" };

/** Never share a seed phrase or private key: shown above every form. */
export function SeedWarning() {
  const t = useTranslations("support");
  return <Notice tone="warning" icon={<ShieldAlert className="size-4" />} title={t("seedTitle")}><span data-testid="support-seed-warning">{t("seedBody")}</span></Notice>;
}

export function SupportCenter() {
  const t = useTranslations("support");
  const sp = useSearchParams();
  const router = useRouter();
  const open = sp.get("ticket");
  const [creating, setCreating] = useState(false);
  const list = useApi<{ items: TicketRow[]; total: number }>(open ? null : "/api/support/tickets");

  if (open) return <TicketThread id={open} onBack={() => router.push("/app/support")} />;
  return (
    <div className="grid gap-4">
      <SeedWarning />
      <p className="text-sm text-fg-muted">{t.rich("faqHint", { faq: (c) => <Link href="/faq" className="text-accent hover:underline">{c}</Link> })}</p>
      {creating ? <NewTicket onDone={(id) => { setCreating(false); router.push(`/app/support?ticket=${id}`); }} onCancel={() => setCreating(false)} /> : (
        <div><Button variant="metal" onClick={() => setCreating(true)} data-testid="support-new"><Plus /> {t("newTicket")}</Button></div>
      )}
      {list.error ? <ErrorState message={list.error.message} onRetry={list.refresh} /> : !list.data ? <Skeleton className="h-40" /> : !list.data.items.length ? <EmptyState icon={<LifeBuoy className="size-5" />} title={t("none")} description={t("noneDesc")} /> : (
        <Card><TicketList items={list.data.items} hrefBase="/app/support" /></Card>
      )}
    </div>
  );
}

export function TicketList({ items, hrefBase }: { items: TicketRow[]; hrefBase: string }) {
  const t = useTranslations("support");
  const locale = useLocale();
  return (
    <ul className="divide-y divide-border" data-testid="support-list">
      {items.map((x) => (
        <li key={x.id}>
          <Link href={`${hrefBase}${hrefBase.includes("?") ? "&" : "?"}ticket=${x.id}`} className="flex flex-wrap items-center gap-3 px-5 py-4 hover:bg-surface-2">
            <span className="tabular text-xs text-fg-subtle">#{x.number}</span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{x.subject}</span>
            {x.priority && x.priority !== "normal" && <Badge tone={x.priority === "urgent" ? "negative" : "warning"}>{t(`priority.${x.priority}`)}</Badge>}
            <Badge tone="neutral">{t(`cat.${x.category}`)}</Badge>
            <Badge tone={STATUS_TONE[x.status] ?? "neutral"}>{t(`status.${x.status}`)}</Badge>
            <span className="text-xs text-fg-subtle">{new Date(x.lastMessageAt).toLocaleString(locale)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function NewTicket({ onDone, onCancel }: { onDone: (id: string) => void; onCancel: () => void }) {
  const t = useTranslations("support");
  const [f, setF] = useState({ subject: "", category: "other", body: "" });
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { const r = await api<{ id: string }>("/api/support/tickets", { method: "POST", json: f }); toast.success(t("opened")); onDone(r.id); }
    catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  }
  return (
    <Card>
      <CardHeader><CardTitle>{t("newTicket")}</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-3">
          <Field label={t("subject")} htmlFor="st-subject"><Input id="st-subject" value={f.subject} maxLength={120} onChange={(e) => setF({ ...f, subject: e.target.value })} data-testid="support-subject" /></Field>
          <Field label={t("category")} htmlFor="st-cat"><Select id="st-cat" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} data-testid="support-category">{CATEGORIES.map((c) => <option key={c} value={c}>{t(`cat.${c}`)}</option>)}</Select></Field>
          <Field label={t("message")} htmlFor="st-body" hint={t("messageHint")}><Textarea id="st-body" rows={6} value={f.body} maxLength={4000} onChange={(e) => setF({ ...f, body: e.target.value })} data-testid="support-body" /></Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>{t("cancel")}</Button>
            <Button type="submit" variant="metal" loading={busy} disabled={f.subject.trim().length < 3 || f.body.trim().length < 5} data-testid="support-submit"><Send /> {t("send")}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function TicketThread({ id, onBack, canAct = false }: { id: string; onBack: () => void; canAct?: boolean }) {
  const t = useTranslations("support");
  const locale = useLocale();
  const { data, error, refresh } = useApi<Thread>(`/api/support/tickets/${id}`);
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-64" />;
  const { ticket, staff } = data;
  const closed = ticket.status === "closed";

  async function send() {
    setBusy(true);
    try { await api(`/api/support/tickets/${id}`, { method: "POST", json: { body, internal: staff && internal } }); setBody(""); refresh(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  async function setStatus(status: string, priority?: string) {
    try { await api(`/api/support/tickets/${id}`, { method: "PATCH", json: priority ? { priority } : { status } }); refresh(); }
    catch (e) { toast.error((e as Error).message); }
  }

  return (
    <div className="grid gap-4" data-testid="support-thread">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="rtl:rotate-180" /> {t("back")}</Button>
        <h2 className="min-w-0 flex-1 truncate font-display text-lg font-semibold">#{ticket.number} · {ticket.subject}</h2>
        <Badge tone={STATUS_TONE[ticket.status] ?? "neutral"} data-testid="support-status">{t(`status.${ticket.status}`)}</Badge>
      </div>
      {staff && data.owner && (
        <Notice tone="neutral">{t("ownerInfo", { user: data.owner.username ?? data.owner.id, status: data.owner.status, wallets: data.owner.wallets.map((w) => w.address).join(", ") || "—" })}</Notice>
      )}
      {!staff && <SeedWarning />}
      <Card>
        <ul className="grid gap-3 p-4" data-testid="support-messages">
          {data.messages.map((m) => (
            <li key={m.id} className={cn("max-w-[85%] rounded-2xl border px-4 py-3 text-sm", m.internal ? "border-warning/40 bg-warning/5" : m.fromStaff ? "border-accent/30 bg-accent/5" : "ms-auto border-border bg-surface-2")}>
              <p className="mb-1 flex items-center gap-1.5 text-xs text-fg-subtle">{m.internal && <Lock className="size-3" />}{m.internal ? t("internalNote") : m.fromStaff ? t("fromStaff") : t("fromYou")} · {new Date(m.createdAt).toLocaleString(locale)}</p>
              <p className="whitespace-pre-wrap break-words">{m.body}</p>
            </li>
          ))}
        </ul>
      </Card>
      {!(closed && !staff) && (staff ? canAct : true) && (
        <Card><CardContent className="grid gap-3 pt-5">
          <Textarea rows={4} value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} placeholder={t("replyPlaceholder")} aria-label={t("message")} data-testid="support-reply" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {staff ? <label className="flex items-center gap-2 text-sm text-fg-muted"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> {t("internalToggle")}</label> : <span />}
            <Button variant="metal" loading={busy} disabled={body.trim().length < 5} onClick={send} data-testid="support-reply-send"><Send /> {t("send")}</Button>
          </div>
        </CardContent></Card>
      )}
      <div className="flex flex-wrap gap-2">
        {staff && canAct ? (
          <>
            {(["open", "waiting_user", "resolved", "closed"] as const).filter((s) => s !== ticket.status).map((s) => <Button key={s} size="sm" variant="secondary" onClick={() => setStatus(s)}>{t("markAs", { status: t(`status.${s}`) })}</Button>)}
            <Select aria-label={t("priorityLabel")} value={ticket.priority} onChange={(e) => setStatus("", e.target.value)} className="w-auto">{(["normal", "high", "urgent"] as const).map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}</Select>
          </>
        ) : !staff && (
          <>
            {!closed && <Button size="sm" variant="secondary" onClick={() => setStatus("closed")} data-testid="support-close">{t("closeTicket")}</Button>}
            {ticket.status === "resolved" && <Button size="sm" variant="secondary" onClick={() => setStatus("open")}>{t("reopen")}</Button>}
          </>
        )}
      </div>
    </div>
  );
}
