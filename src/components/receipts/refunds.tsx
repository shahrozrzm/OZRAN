"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ExternalLink, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { CopyButton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { api } from "@/lib/client/api";
import { receiptNo, type NumberedReceipt } from "@/lib/finance/receipt-no";
import { explorerUrl } from "@/lib/solana/constants";
import { fromBaseUnits } from "@/lib/utils";

export type Refund = { id: string; lamports: string; signature: string; refundedAt: string; reason: string };
/** A paid fee with what was paid back of it, as tickets and the operator's ledger get it. */
export type Payment = NumberedReceipt & { id: string; lamports: string; paidAt: string; description: string; payerWallet: string; treasury: string; signature: string; refunds: Refund[] };

/** What was paid back: amount, date, reason and the transaction anyone can check. `onRemove` is for staff. */
export function RefundLines({ refunds, network, onRemove }: { refunds: Refund[]; network: Payment["network"]; onRemove?: (r: Refund) => void }) {
  const t = useTranslations("receipts");
  const locale = useLocale();
  return (
    <ul className="grid gap-2" data-testid="refund-lines">
      {refunds.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="font-semibold tabular" dir="ltr">{fromBaseUnits(r.lamports, 9)} SOL</span>
          <span className="text-fg-muted">{new Date(r.refundedAt).toLocaleString(locale, { timeZone: "UTC" })} UTC</span>
          <a href={explorerUrl("tx", r.signature, network)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent print:text-fg">{t("tx")} <ExternalLink className="size-3 print:hidden" /></a>
          {onRemove && <Button type="button" size="icon" variant="ghost" aria-label={t("staff.remove")} onClick={() => onRemove(r)}><Trash2 /></Button>}
          <span className="basis-full text-xs text-fg-muted [overflow-wrap:anywhere]">{r.reason}</span>
        </li>
      ))}
    </ul>
  );
}

/** Staff: the record of a refund. The SOL itself is sent by the owner, in their own wallet; OZRAN only reads that transaction. */
export function RefundButton({ payment: p, ticketId, onDone }: { payment: Payment; ticketId?: string; onDone: () => void }) {
  const t = useTranslations("receipts.staff");
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ signature: "", reason: "" });
  const [busy, setBusy] = useState(false);
  const left = BigInt(p.lamports) - p.refunds.reduce((sum, r) => sum + BigInt(r.lamports), 0n);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { refund } = await api<{ refund: Refund }>("/api/admin/refunds", { method: "POST", json: { receiptId: p.id, ticketId, ...f } });
      toast.success(t("saved", { amount: fromBaseUnits(refund.lamports, 9) }));
      setF({ signature: "", reason: "" }); setOpen(false); onDone();
    } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  }
  async function remove(r: Refund) {
    if (!(await confirm({ text: t("confirmRemove"), action: t("remove"), danger: true }))) return;
    try { await api(`/api/admin/refunds?id=${encodeURIComponent(r.id)}`, { method: "DELETE" }); toast.success(t("removed")); onDone(); }
    catch (err) { toast.error((err as Error).message); }
  }
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)} data-testid="refund-open"><Undo2 /> {t("open")}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={t("title", { receipt: receiptNo(p) })} description={t("intro")}>
          <form onSubmit={save} className="grid gap-4">
            <ol className="grid list-decimal gap-2 ps-5 text-sm text-fg-muted">
              <li>{t("step1", { amount: fromBaseUnits(left > 0n ? left : 0n, 9) })}
                <span className="mt-1 flex items-center gap-1 rounded-lg bg-surface-2 px-2 py-1.5"><bdi className="min-w-0 flex-1 break-all font-mono text-xs text-fg">{p.payerWallet}</bdi><CopyButton value={p.payerWallet} /></span>
              </li>
              <li>{t("step2")}</li>
            </ol>
            <Field label={t("signature")} htmlFor="rf-sig"><Input id="rf-sig" dir="ltr" className="font-mono text-xs" autoComplete="off" spellCheck={false} value={f.signature} maxLength={100} onChange={(e) => setF({ ...f, signature: e.target.value.trim() })} data-testid="refund-signature" /></Field>
            <Field label={t("reason")} htmlFor="rf-reason"><Input id="rf-reason" value={f.reason} maxLength={500} onChange={(e) => setF({ ...f, reason: e.target.value })} data-testid="refund-reason" /></Field>
            <StillNeeded items={[[f.signature.length < 64, t("signature")], [f.reason.trim().length < 3, t("reason"), 3]]} />
            <Button type="submit" variant="metal" loading={busy} disabled={f.signature.length < 64 || f.reason.trim().length < 3} data-testid="refund-save">{t("save")}</Button>
            {p.refunds.length > 0 && <div className="border-t border-border pt-4"><p className="mb-2 text-sm font-medium">{t("done")}</p><RefundLines refunds={p.refunds} network={p.network} onRemove={remove} /></div>}
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
