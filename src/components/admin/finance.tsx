"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Ban, Plus, Receipt } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ErrorState, Skeleton, Stat } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { formatNumber } from "@/lib/utils";
import { EXPENSE_CATEGORIES, formatMoney, type Currency, type Period } from "@/lib/finance/ledger";
import { CsvButton, Pager, usePageInRange, td, th, useMoney } from "./shared";

type Expense = { id: string; incurredAt: string; category: string; description: string; currency: Currency; amount: string; reference: string | null; voidedAt: string | null; voidReason: string | null };
export type Finance = { expensesUsd: string; expensesLamports: string; netLamports: string | null; expenseCount: number; byCategory: { category: string; usd: string; lamports: string }[] };
export type Source = { feeKey: string; lamports: string; count: number };

/** Revenue by source, expenses and the SOL net result for the chosen period. Expenses are never converted between currencies. */
export function FinancePanel({ period, finance, bySource, totalLamports, canManage, onChange }: { period: Period; finance: Finance; bySource: Source[]; totalLamports: string; canManage: boolean; onChange: () => void }) {
  const t = useTranslations("admin.finance");
  const locale = useLocale();
  const [page, setPage] = useState(1);
  const list = useApi<{ items: Expense[]; total: number; page: number; pageSize: number }>(`/api/admin/expenses?period=${period}&page=${page}`);
  usePageInRange(page, list.data, setPage);
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<Expense | null>(null);
  const [form, setForm] = useState({ incurredAt: new Date().toISOString().slice(0, 10), category: "hosting", description: "", currency: "USD" as Currency, amount: "", reference: "" });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const { sol, usd } = useMoney();
  const total = BigInt(totalLamports);
  const reload = () => { list.refresh(); onChange(); };

  async function add() {
    setBusy(true);
    try { await api("/api/admin/expenses", { method: "POST", json: { ...form, incurredAt: `${form.incurredAt}T12:00:00Z`, reference: form.reference || undefined } }); toast.success(t("added")); setAdding(false); setForm((f) => ({ ...f, description: "", amount: "", reference: "" })); reload(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  async function doVoid() {
    if (!voiding) return;
    setBusy(true);
    try { await api(`/api/admin/expenses/${voiding.id}`, { method: "PATCH", json: { reason } }); toast.success(t("voided")); setVoiding(null); setReason(""); reload(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="grid gap-4" data-testid="finance-panel">
      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardContent className="pt-5"><Stat label={t("expensesUsd")} value={<span data-testid="finance-exp-usd">{usd(finance.expensesUsd)}</span>} sub={t("entries", { n: finance.expenseCount })} /></CardContent></Card>
        <Card><CardContent className="pt-5"><Stat label={t("expensesSol")} value={sol(finance.expensesLamports)} /></CardContent></Card>
        <Card><CardContent className="pt-5"><Stat label={t("netSol")} value={<span data-testid="finance-net" className={finance.netLamports && BigInt(finance.netLamports) < 0n ? "text-negative" : ""}>{finance.netLamports == null ? "—" : sol(finance.netLamports)}</span>} sub={finance.netLamports == null ? t("netDevnet") : t("netNote")} /></CardContent></Card>
      </div>

      <Card>
        <CardHeader><div><CardTitle>{t("bySource")}</CardTitle><CardDescription className="mt-1">{t("bySourceDesc")}</CardDescription></div></CardHeader>
        {!bySource.length ? <CardContent><p className="text-sm text-fg-muted">{t("noRevenue")}</p></CardContent> : (
          <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="finance-sources">
            <thead><tr className="border-b border-border"><th className={th}>{t("source")}</th><th className={th}>{t("count")}</th><th className={`${th} text-end`}>{t("amount")}</th><th className={`${th} text-end`}>{t("share")}</th></tr></thead>
            <tbody>{bySource.map((s) => (
              <tr key={s.feeKey} className="border-b border-border/60 last:border-0">
                <td className={td}>{t.has(`sources.${s.feeKey}`) ? t(`sources.${s.feeKey}`) : s.feeKey}</td>
                <td className={`${td} tabular`}>{formatNumber(s.count, locale)}</td>
                <td className={`${td} text-end tabular`}>{sol(s.lamports)}</td>
                <td className={`${td} text-end tabular`}>{total > 0n ? `${formatNumber(Number((BigInt(s.lamports) * 10_000n) / total) / 100, locale, { maxFrac: 2 })}%` : "—"}</td>
              </tr>))}
            </tbody>
          </table></div>
        )}
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div><CardTitle className="flex items-center gap-2"><Receipt className="size-4" /> {t("expenses")}</CardTitle><CardDescription className="mt-1">{t("expensesDesc")}</CardDescription></div>
          <div className="flex gap-2">
            <CsvButton href={`/api/admin/expenses?period=${period}&format=csv`} />
            {canManage && <Button size="sm" variant="metal" onClick={() => setAdding(true)} data-testid="expense-add"><Plus /> {t("add")}</Button>}
          </div>
        </CardHeader>
        {finance.byCategory.length > 0 && (
          <CardContent className="flex flex-wrap gap-2 pt-0">
            {finance.byCategory.map((c) => <Badge key={c.category} tone="neutral">{t(`cat.${c.category}`)}: {[c.usd !== "0" ? usd(c.usd) : null, c.lamports !== "0" ? sol(c.lamports) : null].filter(Boolean).join(" + ")}</Badge>)}
          </CardContent>
        )}
        {list.error ? <CardContent><ErrorState message={list.error.message} onRetry={list.refresh} /></CardContent> : !list.data ? <CardContent><Skeleton className="h-24" /></CardContent> : !list.data.items.length ? <CardContent><p className="text-sm text-fg-muted">{t("noExpenses")}</p></CardContent> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm" data-testid="expense-list">
              <thead><tr className="border-b border-border"><th className={th}>{t("date")}</th><th className={th}>{t("category")}</th><th className={th}>{t("description")}</th><th className={`${th} text-end`}>{t("amount")}</th><th className={th} /></tr></thead>
              <tbody>{list.data.items.map((e) => (
                <tr key={e.id} className={`border-b border-border/60 last:border-0 ${e.voidedAt ? "text-fg-subtle line-through" : ""}`}>
                  <td className={`${td} whitespace-nowrap text-xs`}>{new Date(e.incurredAt).toLocaleDateString(locale)}</td>
                  <td className={td}>{t(`cat.${e.category}`)}</td>
                  <td className={`${td} max-w-[260px] truncate`} title={e.voidReason ? `${e.description} — ${e.voidReason}` : e.description}>{e.description}{e.reference ? <span className="text-fg-subtle"> · {e.reference}</span> : null}</td>
                  <td className={`${td} text-end tabular`} dir="ltr">{e.currency === "USD" ? usd(formatMoney(BigInt(e.amount), "USD")) : sol(e.amount)}</td>
                  <td className={`${td} text-end`}>{e.voidedAt ? <Badge tone="neutral">{t("void")}</Badge> : canManage && <Button size="sm" variant="ghost" onClick={() => { setReason(""); setVoiding(e); }} aria-label={t("voidAction")}><Ban /></Button>}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && <Pager page={list.data.page} total={list.data.total} pageSize={list.data.pageSize} onPage={setPage} />}
      </Card>

      <Dialog open={adding} onOpenChange={(o) => !busy && setAdding(o)}>
        <DialogContent title={t("add")} description={t("addDesc")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("date")} htmlFor="exp-date"><Input id="exp-date" type="date" value={form.incurredAt} onChange={(e) => setForm({ ...form, incurredAt: e.target.value })} /></Field>
            <Field label={t("category")} htmlFor="exp-cat"><Select id="exp-cat" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`cat.${c}`)}</option>)}</Select></Field>
            <Field label={t("description")} htmlFor="exp-desc" className="sm:col-span-2"><Input id="exp-desc" value={form.description} maxLength={200} onChange={(e) => setForm({ ...form, description: e.target.value })} data-testid="expense-desc" /></Field>
            <Field label={t("currency")} htmlFor="exp-cur"><Select id="exp-cur" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })} data-testid="expense-currency"><option value="USD">USD</option><option value="SOL">SOL</option></Select></Field>
            <Field label={t("amount")} htmlFor="exp-amt"><Input id="exp-amt" inputMode="decimal" dir="ltr" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value.replace(",", ".") })} data-testid="expense-amount" /></Field>
            <Field label={t("reference")} htmlFor="exp-ref" className="sm:col-span-2"><Input id="exp-ref" value={form.reference} maxLength={200} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
          </div>
          <StillNeeded className="mt-3" items={[[!form.incurredAt, t("date")], [form.description.trim().length < 3, t("description"), 3], [!form.amount, t("amount")]]} />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => setAdding(false)}>{t("cancel")}</Button>
            <Button variant="metal" loading={busy} disabled={!form.incurredAt || form.description.trim().length < 3 || !form.amount} onClick={add} data-testid="expense-save">{t("save")}</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!voiding} onOpenChange={(o) => !busy && !o && setVoiding(null)}>
        <DialogContent title={t("voidTitle")} description={t("voidDesc")}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={t("voidReason")} aria-label={t("voidReason")} />
          <StillNeeded className="mt-3" items={[[reason.trim().length < 5, t("voidReason"), 5]]} />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => setVoiding(null)}>{t("cancel")}</Button>
            <Button variant="danger" loading={busy} disabled={reason.trim().length < 5} onClick={doVoid}>{t("voidAction")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
