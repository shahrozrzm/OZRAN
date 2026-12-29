"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ExternalLink, Search, Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Address, EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { formatNumber, timeAgo } from "@/lib/utils";
import { receiptNo } from "@/lib/finance/receipt-no";
import { explorerUrl } from "@/lib/solana/constants";
import type { Payment } from "@/components/receipts/refunds";
import { CsvButton, Pager, usePageInRange, iso, th, td, useMoney, type AdminTabProps } from "./shared";

type Row = { id: string; email: string | null; username: string | null; status: string; createdAt: string; lastLoginAt: string | null; adminRole: { id: string; name: string } | null; profile: { displayName: string | null } | null; wallets: { address: string }[]; _count: { tokens: number; projects: number; trades: number } };
type Detail = { user: Row & { secondFactor: boolean; loginEvents: { method: string; success: boolean; reason: string | null; newDevice: boolean; createdAt: string }[]; sessions: { id: string; method: string; userAgent: string | null; lastSeenAt: string }[] }; payments: Payment[]; paid: { network: "devnet" | "mainnet"; lamports: string; count: number }[] };
const STATUS_TONE: Record<string, "positive" | "warning" | "negative" | "neutral"> = { ACTIVE: "positive", RESTRICTED: "warning", SUSPENDED: "negative", DELETED: "neutral" };

export function AdminUsers({ permissions }: AdminTabProps) {
  const t = useTranslations("admin");
  const locale = useLocale();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const qs = new URLSearchParams({ page: String(page), ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}) });
  const { data, error, refresh } = useApi<{ items: Row[]; total: number; pageSize: number }>(`/api/admin/users?${qs}`);
  usePageInRange(page, data, setPage);
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
        <div className="relative min-w-56 flex-1"><Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" /><Input aria-label={t("users.search")} placeholder={t("users.search")} className="ps-9" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div>
        <Select aria-label={t("users.status")} className="w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{t("all")}</option>{["ACTIVE", "RESTRICTED", "SUSPENDED", "DELETED"].map((s) => <option key={s} value={s}>{t(`userStatus.${s}`)}</option>)}
        </Select>
        <CsvButton href={`/api/admin/users?${new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}), format: "csv" })}`} />
      </div>
      {error ? <div className="p-5"><ErrorState message={error.message} onRetry={refresh} /></div> : !data ? <div className="p-5"><Skeleton className="h-48" /></div> : !data.items.length ? <div className="p-5"><EmptyState icon={<Users className="size-5" />} title={t("none")} /></div> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-border"><th className={th}>{t("users.user")}</th><th className={th}>{t("users.wallet")}</th><th className={th}>{t("users.status")}</th><th className={th}>{t("users.role")}</th><th className={`${th} text-end`}>{t("users.activity")}</th><th className={th}>{t("users.joined")}</th></tr></thead>
              <tbody>
                {data.items.map((u) => (
                  <tr key={u.id} className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-surface-2/60" onClick={() => setOpen(u.id)}>
                    <td className={td}><button type="button" className="text-start font-medium hover:text-accent" onClick={(e) => { e.stopPropagation(); setOpen(u.id); }}>{u.profile?.displayName ?? u.username ?? t("users.unnamed")}</button><p className="font-mono text-[11px] text-fg-subtle">{u.id}</p></td>
                    <td className={`${td} font-mono text-xs`}>{u.wallets[0] ? `${u.wallets[0].address.slice(0, 4)}…${u.wallets[0].address.slice(-4)}${u.wallets.length > 1 ? ` +${u.wallets.length - 1}` : ""}` : u.email ? t("users.emailOnly") : "—"}</td>
                    <td className={td}><Badge tone={STATUS_TONE[u.status]}>{t(`userStatus.${u.status}`)}</Badge></td>
                    <td className={td}>{u.adminRole ? <Badge tone="accent">{u.adminRole.name}</Badge> : <span className="text-fg-subtle">—</span>}</td>
                    <td className={`${td} text-end text-xs tabular text-fg-muted`}>{t("users.counts", { tokens: u._count.tokens, projects: u._count.projects, trades: u._count.trades })}</td>
                    <td className={`${td} text-xs text-fg-muted`}>{timeAgo(u.createdAt, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </>
      )}
      {open && <UserDialog id={open} permissions={permissions} onClose={() => setOpen(null)} onChanged={refresh} />}
    </Card>
  );
}

function UserDialog({ id, permissions, onClose, onChanged }: { id: string; permissions: string[]; onClose: () => void; onChanged: () => void }) {
  const t = useTranslations("admin");
  const locale = useLocale();
  const confirm = useConfirm();
  const { data, error, refresh } = useApi<Detail>(`/api/admin/users/${id}`);
  const roles = useApi<{ roles: { id: string; name: string }[] }>(permissions.includes("admin.roles.manage") ? "/api/admin/roles" : null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const { sol } = useMoney();
  const u = data?.user;
  async function patch(body: object) {
    setBusy(true);
    try { await api(`/api/admin/users/${id}`, { method: "PATCH", json: { ...body, reason: reason || undefined } }); toast.success(t("saved")); void refresh(); onChanged(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={u?.profile?.displayName ?? u?.username ?? t("users.user")} description={u ? `ID ${u.id}` : undefined} className="max-w-2xl">
        {error ? <ErrorState message={error.message} onRetry={refresh} /> : !data || !u ? <Skeleton className="h-48" /> : (
          <div className="grid max-h-[65vh] gap-5 overflow-y-auto pe-1 text-sm [&>*]:min-w-0">
            <div className="flex flex-wrap gap-2"><Badge tone={STATUS_TONE[u.status]}>{t(`userStatus.${u.status}`)}</Badge>{u.adminRole && <Badge tone="accent">{u.adminRole.name}</Badge>}</div>
            <div className="grid gap-1.5">
              <p className="text-xs font-medium text-fg-subtle">{t("users.wallets")}</p>
              {u.wallets.length ? u.wallets.map((w) => <Address key={w.address} value={w.address} head={8} tail={8} />) : <p className="text-fg-muted">—</p>}
              {u.email && <p className="text-fg-muted">{u.email}</p>}
            </div>
            {permissions.includes("admin.users.manage") && u.status !== "DELETED" && (
              <div className="grid gap-3 rounded-xl border border-border p-4">
                <Field label={t("users.reason")} htmlFor="u-reason"><Textarea id="u-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <div className="flex flex-wrap gap-2">
                  {u.status !== "ACTIVE" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => patch({ status: "ACTIVE" })}>{t("users.reactivate")}</Button>}
                  {u.status !== "RESTRICTED" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => patch({ status: "RESTRICTED" })}>{t("users.restrict")}</Button>}
                  {u.status !== "SUSPENDED" && <Button size="sm" variant="secondary" disabled={busy} onClick={async () => { if (await confirm({ text: t("users.confirmSuspend"), action: t("users.suspend"), danger: true })) await patch({ status: "SUSPENDED" }); }}>{t("users.suspend")}</Button>}
                </div>
                <p className="text-[11px] text-fg-subtle">{t("users.statusNote")}</p>
              </div>
            )}
            {roles.error && <ErrorState message={roles.error.message} onRetry={roles.refresh} />}
            {roles.data && (
              <Field label={t("users.role")} htmlFor="u-role">
                <Select id="u-role" value={u.adminRole?.id ?? ""} disabled={busy} onChange={async (e) => { const roleId = e.target.value || null; if (await confirm({ text: t("users.confirmRole"), action: t("save") })) await patch({ roleId }); }}>
                  <option value="">{t("users.noRole")}</option>{roles.data.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </Select>
              </Field>
            )}
            {roles.data && u.adminRole && u.secondFactor && (
              <div className="grid gap-2 rounded-xl border border-border p-4"><p className="text-fg-muted">{t("users.secondFactorOn")}</p>
                <Button size="sm" variant="secondary" className="justify-self-start" disabled={busy} onClick={async () => {
                  if (!(await confirm({ text: t("users.confirmSecondFactor"), action: t("users.removeSecondFactor"), danger: true }))) return;
                  setBusy(true);
                  try { await api(`/api/admin/second-factor/${id}`, { method: "DELETE" }); toast.success(t("saved")); void refresh(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
                }}>{t("users.removeSecondFactor")}</Button></div>
            )}
            <div data-testid="user-payments">
              <p className="mb-2 text-xs font-medium text-fg-subtle">{t("users.payments")}</p>
              {!data.payments.length ? <p className="text-fg-muted">{t("users.noPayments")}</p> : (
                <>
                  <p className="mb-2 flex flex-wrap gap-x-4 gap-y-1">{[...data.paid].sort((a, b) => b.network.localeCompare(a.network)).map((p) => <span key={p.network}>{t(`users.paid.${p.network}`, { amount: iso(sol(p.lamports)), n: formatNumber(p.count, locale) })}</span>)}</p>
                  <ul className="grid gap-1.5">{data.payments.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-fg-muted">
                      <span className="font-mono text-fg" dir="ltr">{receiptNo(p)}</span><span className="tabular text-fg" dir="ltr">{sol(p.lamports)}</span>
                      <span>{new Date(p.paidAt).toLocaleDateString(locale)}</span>
                      <a href={explorerUrl("tx", p.signature, p.network)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent">{t("revenue.tx")} <ExternalLink className="size-3" /></a>
                      {p.refunds.length > 0 && <span className="text-warning">{t("revenue.refunded", { amount: iso(sol(p.refunds.reduce((sum, r) => sum + BigInt(r.lamports), 0n).toString())) })}</span>}
                      <span className="basis-full truncate">{p.description}</span>
                    </li>))}
                  </ul>
                </>
              )}
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-fg-subtle">{t("users.sessions", { n: u.sessions.length })}</p>
              {u.sessions.map((s) => <p key={s.id} className="truncate text-xs text-fg-muted">{s.method} · {timeAgo(s.lastSeenAt, locale)} · {s.userAgent ?? "—"}</p>)}
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-fg-subtle">{t("users.logins")}</p>
              <ul className="grid gap-1">{u.loginEvents.map((l, i) => <li key={i} className="flex gap-2 text-xs"><Badge tone={l.success ? "positive" : "negative"}>{l.success ? t("users.ok") : t("users.failed")}</Badge><span className="text-fg-muted">{l.method}{l.newDevice ? ` · ${t("users.newDevice")}` : ""}{l.reason ? ` · ${l.reason}` : ""} · {timeAgo(l.createdAt, locale)}</span></li>)}</ul>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
