"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/misc";
import { api, ClientApiError } from "@/lib/client/api";
import { fromBaseUnits, toBaseUnits } from "@/lib/utils";
import { ACCEPTED, acceptedInfo, type LaunchView } from "./types";

const MODELS = ["FIXED_PRICE", "WHITELIST", "PUBLIC", "FAIR_LAUNCH", "POOL"] as const;
/** datetime-local value in the viewer's zone */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function LaunchEditor({ projectId, launch, tokenDecimals, open, onOpenChange, onSaved }: { projectId: string; launch?: LaunchView; tokenDecimals: number | null; open: boolean; onOpenChange: (v: boolean) => void; onSaved: () => void }) {
  const t = useTranslations("launchpad");
  const tc = useTranslations("common");
  const acc0 = launch ? acceptedInfo(launch.acceptedMint) : ACCEPTED[0];
  const h = (v: string | null | undefined, d: number) => (v ? fromBaseUnits(v, d) : "");
  const [f, setF] = useState(() => ({
    model: launch?.model ?? "FIXED_PRICE", acceptedMint: acc0.mint,
    hardCap: h(launch?.hardCap, acc0.decimals), softCap: h(launch?.softCap, acc0.decimals),
    minContribution: h(launch?.minContribution, acc0.decimals), maxContribution: h(launch?.maxContribution, acc0.decimals),
    tokenAllocation: tokenDecimals != null ? h(launch?.tokenAllocation, tokenDecimals) : "",
    liquidityPercent: String(launch?.liquidityPercent ?? 0),
    startsAt: localInput(launch ? new Date(launch.startsAt) : new Date(Date.now() + 7 * 86400_000)),
    endsAt: localInput(launch ? new Date(launch.endsAt) : new Date(Date.now() + 14 * 86400_000)),
    tge: launch?.vesting ? String(launch.vesting.tgePercent) : "", cliff: launch?.vesting ? String(launch.vesting.cliffDays) : "", duration: launch?.vesting ? String(launch.vesting.durationDays) : "",
    refundPolicy: launch?.refundPolicy ?? "", whitelist: (launch?.whitelist ?? []).join("\n"),
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const acc = acceptedInfo(f.acceptedMint);
  const num = (v: string) => v.replace(/[^\d.]/g, "");

  async function save() {
    if (tokenDecimals == null) return;
    setErrors({});
    let body;
    // An emptied date used to throw here without a field name, and the button did nothing (BUG-099).
    const undated = (["startsAt", "endsAt"] as const).filter((k) => Number.isNaN(Date.parse(f[k])));
    if (undated.length) { setErrors(Object.fromEntries(undated.map((k) => [k, t("launch.dateNeeded")]))); toast.error(t("launch.dateNeeded")); return; }
    try {
      const units = (k: "hardCap" | "softCap" | "minContribution" | "maxContribution", d = acc.decimals) => { try { return toBaseUnits(f[k] || "0", d).toString(); } catch (e) { throw Object.assign(new Error((e as Error).message), { field: k }); } };
      body = {
        model: f.model, acceptedMint: f.acceptedMint,
        hardCap: units("hardCap"), softCap: f.softCap ? units("softCap") : undefined,
        minContribution: units("minContribution"), maxContribution: units("maxContribution"),
        tokenAllocation: (() => { try { return toBaseUnits(f.tokenAllocation || "0", tokenDecimals).toString(); } catch (e) { throw Object.assign(new Error((e as Error).message), { field: "tokenAllocation" }); } })(),
        liquidityPercent: Number(f.liquidityPercent) || 0,
        startsAt: new Date(f.startsAt).toISOString(), endsAt: new Date(f.endsAt).toISOString(),
        vesting: f.tge || f.cliff || f.duration ? { tgePercent: Number(f.tge) || 0, cliffDays: Number(f.cliff) || 0, durationDays: Number(f.duration) || 0 } : undefined,
        refundPolicy: f.refundPolicy || undefined,
        whitelist: f.whitelist.split(/[\s,]+/).filter(Boolean),
      };
    } catch (e) { setErrors({ [(e as { field?: string }).field ?? ""]: (e as Error).message }); toast.error((e as Error).message); return; }
    setBusy(true);
    try {
      await api(`/api/projects/${projectId}/launch`, { method: "PUT", json: body });
      toast.success(t("launchSaved")); onOpenChange(false); onSaved();
    } catch (e) {
      if (e instanceof ClientApiError && Array.isArray(e.details)) {
        const fe: Record<string, string> = {};
        for (const d of e.details as { path: string; message: string }[]) fe[d.path.split(".")[0]] ??= d.message;
        setErrors(fe);
      }
      toast.error((e as Error).message);
    } finally { setBusy(false); }
  }

  const amt = (k: "hardCap" | "softCap" | "minContribution" | "maxContribution", optional = false) => (
    <Field label={`${t(`launch.${k}`)} (${acc.symbol})`} htmlFor={`le-${k}`} error={errors[k]} hint={optional ? t("optional") : undefined}>
      <Input id={`le-${k}`} inputMode="decimal" className="tabular" value={f[k]} onChange={(e) => set(k, num(e.target.value))} />
    </Field>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent title={t("launch.editTitle")} description={t("launch.editDesc")} className="max-w-2xl">
        {tokenDecimals == null ? <Notice tone="warning">{t("launch.needMint")}</Notice> : (
          <div className="grid max-h-[65vh] gap-4 overflow-y-auto pe-1 md:grid-cols-2">
            <Notice tone="signal" className="md:col-span-2">{t("noSales")}</Notice>
            <Field label={t("launch.model")} htmlFor="le-model"><Select id="le-model" value={f.model} onChange={(e) => set("model", e.target.value)}>{MODELS.map((m) => <option key={m} value={m}>{t(`models.${m}`)}</option>)}</Select></Field>
            <Field label={t("launch.accepted")} htmlFor="le-acc"><Select id="le-acc" value={f.acceptedMint} onChange={(e) => set("acceptedMint", e.target.value)}>{ACCEPTED.map((a) => <option key={a.mint} value={a.mint}>{a.symbol}</option>)}</Select></Field>
            {amt("hardCap")}{amt("softCap", true)}{amt("minContribution")}{amt("maxContribution")}
            <Field label={t("launch.tokenAllocation")} htmlFor="le-alloc" error={errors.tokenAllocation}><Input id="le-alloc" inputMode="decimal" className="tabular" value={f.tokenAllocation} onChange={(e) => set("tokenAllocation", num(e.target.value))} /></Field>
            <Field label={t("launch.liquidityPercent")} htmlFor="le-liq" error={errors.liquidityPercent}><Input id="le-liq" inputMode="numeric" className="tabular" value={f.liquidityPercent} onChange={(e) => set("liquidityPercent", e.target.value.replace(/\D/g, "").slice(0, 3))} /></Field>
            <Field label={t("launch.startsAt")} htmlFor="le-start" error={errors.startsAt}><Input id="le-start" type="datetime-local" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} /></Field>
            <Field label={t("launch.endsAt")} htmlFor="le-end" error={errors.endsAt}><Input id="le-end" type="datetime-local" value={f.endsAt} onChange={(e) => set("endsAt", e.target.value)} /></Field>
            <fieldset className="grid grid-cols-3 gap-3 md:col-span-2">
              <legend className="mb-2 text-sm font-medium">{t("launch.vesting")} <span className="font-normal text-fg-subtle">({t("optional")})</span></legend>
              <Field label={t("launch.tge")} htmlFor="le-tge" error={errors.vesting}><Input id="le-tge" inputMode="decimal" value={f.tge} onChange={(e) => set("tge", num(e.target.value))} /></Field>
              <Field label={t("launch.cliff")} htmlFor="le-cliff"><Input id="le-cliff" inputMode="numeric" value={f.cliff} onChange={(e) => set("cliff", e.target.value.replace(/\D/g, ""))} /></Field>
              <Field label={t("launch.duration")} htmlFor="le-dur"><Input id="le-dur" inputMode="numeric" value={f.duration} onChange={(e) => set("duration", e.target.value.replace(/\D/g, ""))} /></Field>
            </fieldset>
            {f.model === "WHITELIST" && <Field label={t("launch.whitelist")} htmlFor="le-wl" error={errors.whitelist} hint={t("launch.whitelistHint")} className="md:col-span-2"><Textarea id="le-wl" rows={4} className="font-mono text-xs" value={f.whitelist} onChange={(e) => set("whitelist", e.target.value)} /></Field>}
            <Field label={t("launch.refundPolicy")} htmlFor="le-ref" error={errors.refundPolicy} className="md:col-span-2"><Textarea id="le-ref" rows={3} value={f.refundPolicy} onChange={(e) => set("refundPolicy", e.target.value)} /></Field>
          </div>
        )}
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>{tc("cancel")}</Button>
          <Button variant="metal" loading={busy} disabled={tokenDecimals == null} onClick={save}>{t("launch.save")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
