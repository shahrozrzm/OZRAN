"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { CheckCircle2, Flag } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/input";
import { StillNeeded } from "@/components/ui/still-needed";
import { api } from "@/lib/client/api";
import { REPORT_REASONS, type ReportTarget } from "@/lib/content-reports";

type Props = { type: ReportTarget; id: string; network: "devnet" | "mainnet"; name: string };

/** Lets anyone, with or without an account, tell staff that a project, a launch or a token made here breaks the rules. */
export function ReportButton(p: Props) {
  const t = useTranslations("report");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} data-testid="report-open"><Flag /> {t("button")}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={t("title", { name: p.name })} description={t("description")}><ReportForm {...p} /></DialogContent>
      </Dialog>
    </>
  );
}

function ReportForm({ type, id, network }: Props) {
  const t = useTranslations("report");
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [state, setState] = useState<"edit" | "busy" | "sent">("edit");
  async function send() {
    setState("busy");
    try {
      await api("/api/reports", { method: "POST", json: { type, id, network, reason, details: details.trim() || undefined } });
      setState("sent");
    } catch (e) { toast.error((e as Error).message); setState("edit"); }
  }
  if (state === "sent") return (
    <div className="flex items-start gap-3 text-sm" role="status" data-testid="report-sent">
      <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-positive" />
      <div><p className="font-medium">{t("sentTitle")}</p><p className="mt-1 text-fg-muted">{t("sent")}</p></div>
    </div>
  );
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <Field label={t("reason")} htmlFor="report-reason">
        <Select id="report-reason" required value={reason} onChange={(e) => setReason(e.target.value)} data-testid="report-reason">
          <option value="" disabled>{t("choose")}</option>
          {REPORT_REASONS.map((r) => <option key={r} value={r}>{t(`reasons.${r}`)}</option>)}
        </Select>
      </Field>
      <Field label={t("details")} htmlFor="report-details" hint={t("detailsHint")}>
        <Textarea id="report-details" rows={4} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} data-testid="report-details" />
      </Field>
      <p className="text-xs leading-relaxed text-fg-subtle">{t.rich("limits", { rules: (c) => <Link href="/legal/acceptable-use" target="_blank" className="underline hover:text-fg">{c}</Link> })}</p>
      <StillNeeded items={[[!reason, t("reason")]]} />
      <Button type="submit" variant="metal" disabled={!reason} loading={state === "busy"} data-testid="report-send">{t("send")}</Button>
    </form>
  );
}
