"use client";
/**
 * Developer settings: read-only API keys and outbound webhooks. Secrets (API keys, webhook signing secrets) are shown
 * exactly once, right after they are created, and are never readable again.
 */
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AnimatePresence, motion } from "motion/react";
import { KeyRound, Plus, RefreshCw, Send, Trash2, Webhook } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch, CopyButton, EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";

type Key = { id: string; name: string; prefix: string; scopes: string[]; expiresAt: string | null; lastUsedAt: string | null; revokedAt: string | null; createdAt: string };
type Endpoint = { id: string; url: string; description: string | null; events: string[]; active: boolean; failureStreak: number; disabledReason: string | null; createdAt: string };
type Delivery = { id: string; eventId: string; event: string; status: "pending" | "delivered" | "failed"; attempts: number; lastStatus: number | null; lastError: string | null; nextAttemptAt: string; deliveredAt: string | null; createdAt: string };

function Secret({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="grid gap-1.5 rounded-xl border border-warning/40 bg-warning/5 p-3" data-testid="secret-once">
      <p className="text-xs font-medium text-warning">{label}</p>
      <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-surface-2 px-2 py-1.5 text-xs" dir="ltr" data-testid="secret-value">{value}</code><CopyButton value={value} /></div>
      <p className="text-xs text-fg-muted">{note}</p>
    </motion.div>
  );
}

export function DeveloperSettings() {
  return <div className="grid gap-5"><ApiKeys /><Webhooks /></div>;
}

function ApiKeys() {
  const t = useTranslations("developer");
  const locale = useLocale();
  const confirm = useConfirm();
  const keys = useApi<{ keys: Key[]; scopes: string[] }>("/api/me/api-keys");
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["transactions:read"]);
  const [expires, setExpires] = useState("90");
  const [created, setCreated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const date = (d: string) => new Date(d).toLocaleDateString(locale, { dateStyle: "medium" });

  async function create() {
    setBusy(true);
    try {
      const r = await api<{ key: { key: string } }>("/api/me/api-keys", { method: "POST", json: { name, scopes, expiresInDays: expires === "never" ? undefined : Number(expires) } });
      setCreated(r.key.key); setName(""); keys.refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  async function revoke(k: Key) {
    if (!(await confirm({ text: t("revokeConfirm", { name: k.name }), action: t("revoke"), danger: true }))) return;
    try { await api(`/api/me/api-keys/${k.id}`, { method: "DELETE" }); keys.refresh(); toast.success(t("revoked")); } catch (e) { toast.error((e as Error).message); }
  }

  return (
    <Card data-testid="api-keys">
      <CardHeader className="flex-col gap-1"><CardTitle className="flex items-center gap-2 text-base"><KeyRound className="size-4" aria-hidden /> {t("keysTitle")}</CardTitle><CardDescription>{t("keysDesc")}</CardDescription></CardHeader>
      <CardContent className="grid gap-4">
        <Notice tone="neutral">{t("readOnlyNote")}</Notice>
        <AnimatePresence>{created && <Secret label={t("keyOnce")} value={created} note={t("keyOnceNote")} />}</AnimatePresence>
        <div className="grid gap-3 rounded-xl border border-border p-3">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={t("keyNamePh")} aria-label={t("keyName")} data-testid="key-name" />
          <fieldset className="flex flex-wrap gap-2"><legend className="mb-1 text-xs text-fg-muted">{t("scopes")}</legend>
            {(keys.data?.scopes ?? []).map((s) => {
              const on = scopes.includes(s);
              return <button key={s} type="button" aria-pressed={on} onClick={() => setScopes(on ? scopes.filter((x) => x !== s) : [...scopes, s])} className={`min-h-9 rounded-lg border px-3 text-xs ${on ? "border-accent bg-accent/10 text-fg" : "border-border text-fg-muted"}`} title={t(`scope.${s.replace(":", "_")}`)} dir="ltr">{s}</button>;
            })}
          </fieldset>
          <label className="grid gap-1 text-xs text-fg-muted">{t("expires")}
            <select className="h-10 w-48 rounded-lg border border-border bg-surface px-2 text-sm text-fg" value={expires} onChange={(e) => setExpires(e.target.value)}>
              {["30", "90", "365"].map((d) => <option key={d} value={d}>{t("days", { n: Number(d) })}</option>)}<option value="never">{t("never")}</option>
            </select></label>
          <StillNeeded items={[[!name.trim(), t("keyName")], [!scopes.length, t("scopes")]]} />
          <Button className="justify-self-start" onClick={create} loading={busy} disabled={!name.trim() || !scopes.length} data-testid="key-create"><Plus /> {t("createKey")}</Button>
        </div>
        {keys.error ? <ErrorState message={keys.error.message} onRetry={keys.refresh} /> : !keys.data ? <Skeleton className="h-16" /> : !keys.data.keys.length ? <p className="text-sm text-fg-muted">{t("noKeys")}</p> : (
          <ul className="grid gap-2">
            {keys.data.keys.map((k) => {
              const expired = !!k.expiresAt && new Date(k.expiresAt) < new Date();
              return (
                <li key={k.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border px-3 py-2 text-sm" data-testid="key-row">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{k.name} <code className="text-xs text-fg-muted" dir="ltr">{k.prefix}…</code></p>
                    <p className="text-xs text-fg-subtle"><span dir="ltr">{k.scopes.join(", ")}</span> · {t("createdOn", { date: date(k.createdAt) })} · {k.lastUsedAt ? t("lastUsed", { date: date(k.lastUsedAt) }) : t("neverUsed")}{k.expiresAt && ` · ${t("expiresOn", { date: date(k.expiresAt) })}`}</p>
                  </div>
                  {k.revokedAt ? <Badge tone="negative">{t("revokedBadge")}</Badge> : expired ? <Badge>{t("expired")}</Badge> : <Button size="sm" variant="secondary" onClick={() => revoke(k)} data-testid="key-revoke"><Trash2 /> {t("revoke")}</Button>}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-fg-subtle">{t.rich("keysUsage", { code: (c) => <code dir="ltr">{c}</code> })}</p>
      </CardContent>
    </Card>
  );
}

function Webhooks() {
  const t = useTranslations("developer");
  const locale = useLocale();
  const confirm = useConfirm();
  const list = useApi<{ endpoints: Endpoint[]; events: string[]; max: number }>("/api/me/webhooks");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["token.created"]);
  const [secret, setSecret] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      const r = await api<{ secret: string }>("/api/me/webhooks", { method: "POST", json: { url, events } });
      setSecret(r.secret); setUrl(""); list.refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  const [acting, setActing] = useState<string | null>(null);
  const act = async (key: string, fn: () => Promise<unknown>) => { setActing(key); try { await fn(); list.refresh(); } catch (e) { toast.error((e as Error).message); } finally { setActing(null); } };

  return (
    <Card data-testid="webhooks">
      <CardHeader className="flex-col gap-1"><CardTitle className="flex items-center gap-2 text-base"><Webhook className="size-4" aria-hidden /> {t("hooksTitle")}</CardTitle><CardDescription>{t("hooksDesc")}</CardDescription></CardHeader>
      <CardContent className="grid gap-4">
        <AnimatePresence>{secret && <Secret label={t("secretOnce")} value={secret} note={t("secretOnceNote")} />}</AnimatePresence>
        <div className="grid gap-3 rounded-xl border border-border p-3">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/ozran-webhook" aria-label={t("url")} inputMode="url" dir="ltr" data-testid="hook-url" />
          <fieldset className="flex flex-wrap gap-2"><legend className="mb-1 text-xs text-fg-muted">{t("events")}</legend>
            {(list.data?.events ?? []).map((ev) => {
              const on = events.includes(ev);
              return <button key={ev} type="button" aria-pressed={on} onClick={() => setEvents(on ? events.filter((x) => x !== ev) : [...events, ev])} className={`min-h-9 rounded-lg border px-3 text-xs ${on ? "border-accent bg-accent/10 text-fg" : "border-border text-fg-muted"}`} dir="ltr">{ev}</button>;
            })}
          </fieldset>
          <StillNeeded items={[[!url.trim(), t("url")], [!events.length, t("events")]]} />
          <Button className="justify-self-start" onClick={create} loading={busy} disabled={!url.trim() || !events.length} data-testid="hook-create"><Plus /> {t("addEndpoint")}</Button>
        </div>
        {list.error ? <ErrorState message={list.error.message} onRetry={list.refresh} /> : !list.data ? <Skeleton className="h-16" /> : !list.data.endpoints.length ? <EmptyState icon={<Webhook className="size-5" />} title={t("noHooks")} /> : (
          <ul className="grid gap-3">
            {list.data.endpoints.map((ep) => (
              <li key={ep.id} className="grid gap-2 rounded-xl border border-border p-3" data-testid="hook-row">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 break-all text-xs" dir="ltr">{ep.url}</code>
                  <label className="flex items-center gap-2 text-xs text-fg-muted">{ep.active ? t("on") : t("off")}<Switch checked={ep.active} disabled={!!acting} onCheckedChange={(v) => act(`on:${ep.id}`, () => api(`/api/me/webhooks/${ep.id}`, { method: "PATCH", json: { active: v } }))} aria-label={t("enabled")} /></label>
                </div>
                <p className="text-xs text-fg-subtle" dir="ltr">{ep.events.join(", ")}</p>
                {ep.disabledReason && <Notice tone="warning">{ep.disabledReason}</Notice>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" data-testid="hook-test" loading={acting === `test:${ep.id}`} disabled={!!acting} onClick={() => act(`test:${ep.id}`, async () => { const r = await api<{ ok: boolean; status: number | null; error: string | null }>(`/api/me/webhooks/${ep.id}/test`, { method: "POST" }); if (r.ok) toast.success(t("testOk", { status: r.status ?? 0 })); else toast.error(t("testFailed", { error: r.error ?? "" })); setOpen(ep.id); })}><Send /> {t("sendTest")}</Button>
                  <Button size="sm" variant="secondary" loading={acting === `rotate:${ep.id}`} disabled={!!acting} onClick={() => act(`rotate:${ep.id}`, async () => { if (!(await confirm({ text: t("rotateConfirm"), action: t("rotate"), danger: true }))) return; setSecret((await api<{ secret: string }>(`/api/me/webhooks/${ep.id}/rotate`, { method: "POST" })).secret); })}><RefreshCw /> {t("rotate")}</Button>
                  <Button size="sm" variant="secondary" aria-expanded={open === ep.id} onClick={() => setOpen(open === ep.id ? null : ep.id)}>{t("deliveries")}</Button>
                  <Button size="sm" variant="secondary" loading={acting === `delete:${ep.id}`} disabled={!!acting} onClick={() => act(`delete:${ep.id}`, async () => { if (await confirm({ text: t("deleteConfirm"), action: t("delete"), danger: true })) await api(`/api/me/webhooks/${ep.id}`, { method: "DELETE" }); })}><Trash2 /> {t("delete")}</Button>
                </div>
                {open === ep.id && <DeliveryLog id={ep.id} locale={locale} />}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-fg-subtle">{t.rich("hooksVerify", { code: (c) => <code dir="ltr">{c}</code> })}</p>
      </CardContent>
    </Card>
  );
}

function DeliveryLog({ id, locale }: { id: string; locale: string }) {
  const t = useTranslations("developer");
  const d = useApi<{ deliveries: Delivery[] }>(`/api/me/webhooks/${id}/deliveries`, { refreshMs: 15_000 });
  if (d.error) return <ErrorState message={d.error.message} onRetry={d.refresh} />;
  if (!d.data) return <Skeleton className="h-12" />;
  if (!d.data.deliveries.length) return <p className="text-xs text-fg-muted">{t("noDeliveries")}</p>;
  const tone = { delivered: "positive", pending: "warning", failed: "negative" } as const;
  return (
    <div className="overflow-x-auto" data-testid="delivery-log">
      <table className="w-full min-w-[480px] text-xs">
        <thead><tr className="text-fg-subtle"><th className="py-1 text-start font-medium">{t("event")}</th><th className="py-1 text-start font-medium">{t("status")}</th><th className="py-1 text-start font-medium">{t("attempts")}</th><th className="py-1 text-start font-medium">{t("response")}</th><th className="py-1 text-start font-medium">{t("time")}</th></tr></thead>
        <tbody>{d.data.deliveries.map((x) => (
          <tr key={x.id} className="border-t border-border/60">
            <td className="py-1.5" dir="ltr">{x.event}</td>
            <td><Badge tone={tone[x.status]}>{t(`dstatus.${x.status}`)}</Badge></td>
            <td className="tabular">{x.attempts}</td>
            <td dir="ltr">{x.lastStatus ?? "—"}{x.lastError && ` · ${x.lastError}`}</td>
            <td>{new Date(x.createdAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
