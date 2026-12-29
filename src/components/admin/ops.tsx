"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { BellRing, CheckCircle2, Eye, Link2, OctagonPause, Play, RotateCcw, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { Pager, usePageInRange, type AdminTabProps } from "./shared";

type Alert = { id: string; severity: "info" | "warning" | "critical"; category: string; title: string; detail: string | null; reference: string | null; count: number; firstSeen: string; lastSeen: string; status: "open" | "acknowledged" | "resolved"; notifiedAt: string | null };
type State = Record<string, { paused: boolean; reason?: string; at?: string }>;
const SWITCHES = ["tokenCreation", "launchpadNew", "launchpadContribute", "trading", "copyAutomation", "uploads"] as const;
const TONE = { info: "neutral", warning: "warning", critical: "negative" } as const;

/** Monitoring: alert history with acknowledge/resolve, notification channels, emergency switches, audit chain check. */
export function AdminOps({ permissions }: AdminTabProps) {
  const t = useTranslations("admin.ops");
  const locale = useLocale();
  const canManage = permissions.includes("admin.settings.manage");
  const [status, setStatus] = useState<"open" | "acknowledged" | "resolved">("open");
  const [page, setPage] = useState(1);
  const alerts = useApi<{ items: Alert[]; total: number; page: number; pageSize: number; openCritical: number; channels: { telegram: boolean; email: boolean } }>(`/api/admin/alerts?status=${status}&page=${page}`);
  usePageInRange(page, alerts.data, setPage);
  const em = useApi<{ state: State }>("/api/admin/emergency");
  const [chain, setChain] = useState<{ ok: boolean; rows: number; firstBreak: number | null; reason: string | null } | null>(null);
  const [confirm, setConfirm] = useState<{ key: (typeof SWITCHES)[number]; paused: boolean } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const [sending, setSending] = useState<string | null>(null);
  /** One request of a button at a time: a second press would send a second test message or log a second entry. */
  async function once(what: string, call: () => Promise<void>) {
    if (sending) return;
    setSending(what);
    try { await call(); } catch (e) { toast.error((e as Error).message); } finally { setSending(null); }
  }
  const act = (a: Alert, action: "acknowledge" | "resolve" | "reopen") => once(a.id, async () => { await api(`/api/admin/alerts/${a.id}`, { method: "PATCH", json: { action } }); await alerts.refresh(); });
  async function flip() {
    if (!confirm) return;
    setBusy(true);
    try { await api("/api/admin/emergency", { method: "PUT", json: { switch: confirm.key, paused: confirm.paused, reason: reason || undefined } }); toast.success(confirm.paused ? t("pausedToast") : t("resumedToast")); setConfirm(null); setReason(""); em.refresh(); alerts.refresh(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  const test = () => once("test", async () => { const r = await api<{ sent: boolean }>("/api/admin/alerts/test", { method: "POST" }); if (r.sent) toast.success(t("testSent")); else toast.error(t("testNotSent")); });
  const verify = () => once("verify", async () => { setChain(null); setChain(await api("/api/admin/audit/verify")); });

  return (
    <div className="grid gap-4" data-testid="admin-ops">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><OctagonPause className="size-4" /> {t("emergencyTitle")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <Notice tone="neutral">{t("emergencyNote")}</Notice>
          {em.error ? <ErrorState message={em.error.message} onRetry={em.refresh} /> : !em.data ? <Skeleton className="h-32" /> : (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {SWITCHES.map((k) => {
                const s = em.data!.state[k];
                return (
                  <li key={k} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid={`switch-${k}`}>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{t(`switch.${k}`)}</p>
                      <p className="text-xs text-fg-subtle">{s.paused ? t("pausedSince", { date: s.at ? new Date(s.at).toLocaleString(locale) : "—", reason: s.reason ?? "—" }) : t("running")}</p>
                    </div>
                    <Badge tone={s.paused ? "negative" : "positive"}>{s.paused ? t("paused") : t("active")}</Badge>
                    {canManage && <Button size="sm" variant={s.paused ? "secondary" : "danger"} onClick={() => { setReason(""); setConfirm({ key: k, paused: !s.paused }); }} data-testid={`switch-${k}-toggle`}>{s.paused ? <><Play /> {t("resume")}</> : <><OctagonPause /> {t("pause")}</>}</Button>}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-xs text-fg-subtle">{t("onchainNote")}</p>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-xl border border-border p-1">
          {(["open", "acknowledged", "resolved"] as const).map((s) => <button key={s} aria-pressed={s === status} onClick={() => { setStatus(s); setPage(1); }} className={`rounded-lg px-3 py-1.5 text-sm ${s === status ? "bg-surface-3 text-fg" : "text-fg-muted"}`}>{t(`status.${s}`)}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
          {alerts.data && <span data-testid="ops-channels">{t("channels", { telegram: alerts.data.channels.telegram ? t("on") : t("off"), email: alerts.data.channels.email ? t("on") : t("off") })}</span>}
          {canManage && <Button size="sm" variant="secondary" loading={sending === "test"} onClick={test}><BellRing /> {t("test")}</Button>}
          <Button size="sm" variant="secondary" loading={sending === "verify"} onClick={verify} data-testid="audit-verify"><Link2 /> {t("verifyChain")}</Button>
        </div>
      </div>
      {chain && <Notice tone={chain.ok ? "positive" : "negative"} icon={<ShieldCheck className="size-4" />}><span data-testid="audit-verify-result">{chain.ok ? t("chainOk", { n: chain.rows }) : t("chainBroken", { seq: chain.firstBreak ?? 0, reason: chain.reason ?? "" })}</span></Notice>}
      {alerts.data && !alerts.data.channels.telegram && !alerts.data.channels.email && <Notice tone="warning">{t("noChannels")}</Notice>}

      {alerts.error ? <ErrorState message={alerts.error.message} onRetry={alerts.refresh} /> : !alerts.data ? <Skeleton className="h-48" /> : !alerts.data.items.length ? <EmptyState icon={<CheckCircle2 className="size-5" />} title={t("none")} /> : (
        <Card>
          <ul className="divide-y divide-border" data-testid="ops-alerts">
            {alerts.data.items.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start gap-3 px-5 py-4">
                <Badge tone={TONE[a.severity]}>{t(`severity.${a.severity}`)}</Badge>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{a.title}</p>
                  {a.detail && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-fg-muted" dir="ltr">{a.detail}</p>}
                  <p className="mt-1 text-xs text-fg-subtle">{a.category} · {t("times", { n: a.count })} · {t("lastSeen", { date: new Date(a.lastSeen).toLocaleString(locale) })}{a.reference ? ` · ${a.reference}` : ""}</p>
                </div>
                <div className="flex gap-1">
                  {a.status === "open" && <Button size="sm" variant="secondary" disabled={!!sending} onClick={() => act(a, "acknowledge")}><Eye /> {t("ack")}</Button>}
                  {a.status !== "resolved" ? <Button size="sm" variant="secondary" disabled={!!sending} onClick={() => act(a, "resolve")}><CheckCircle2 /> {t("resolve")}</Button> : <Button size="sm" variant="secondary" disabled={!!sending} onClick={() => act(a, "reopen")}><RotateCcw /> {t("reopen")}</Button>}
                </div>
              </li>
            ))}
          </ul>
          <Pager page={alerts.data.page} total={alerts.data.total} pageSize={alerts.data.pageSize} onPage={setPage} />
        </Card>
      )}

      <Dialog open={!!confirm} onOpenChange={(o) => !busy && !o && setConfirm(null)}>
        <DialogContent title={confirm?.paused ? t("confirmPause", { name: confirm ? t(`switch.${confirm.key}`) : "" }) : t("confirmResume", { name: confirm ? t(`switch.${confirm.key}`) : "" })} description={confirm?.paused ? t("confirmPauseDesc") : t("confirmResumeDesc")}>
          {confirm?.paused && <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={t("reasonPlaceholder")} aria-label={t("reason")} data-testid="switch-reason" />}
          <StillNeeded className="mt-3" items={[[!!confirm?.paused && reason.trim().length < 5, t("reason"), 5]]} />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => setConfirm(null)}>{t("cancel")}</Button>
            <Button variant={confirm?.paused ? "danger" : "metal"} loading={busy} disabled={!!confirm?.paused && reason.trim().length < 5} onClick={flip} data-testid="switch-confirm">{confirm?.paused ? t("pause") : t("resume")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
