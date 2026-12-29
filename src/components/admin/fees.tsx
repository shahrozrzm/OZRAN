"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { fromBaseUnits, shortAddress, toBaseUnits } from "@/lib/utils";
import { th, td, type AdminTabProps } from "./shared";

type Row = { key: string; network: string | null; lamports: string | null; bps: number | null; treasury: string | null; enabled: boolean; updatedAt: string };
type Data = { fees: Record<string, { unit: "lamports" | "bps"; implemented: boolean }>; rows: Row[]; envTreasury: string | null; allowedTreasuries?: string[] };

export function AdminFees({ permissions }: AdminTabProps) {
  const t = useTranslations("admin");
  const locale = useLocale();
  const { data, error, refresh } = useApi<Data>("/api/admin/fees");
  const [edit, setEdit] = useState<{ fee: string; network: "" | "devnet" | "mainnet" } | null>(null);
  const canManage = permissions.includes("admin.fees.manage");
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-64" />;
  const fmt = (fee: string, r: Row) => data.fees[fee]?.unit === "bps" ? `${((r.bps ?? 0) / 100).toFixed(2)}%` : `${fromBaseUnits(r.lamports ?? "0", 9)} SOL`;
  return (
    <div className="grid gap-4">
      <Notice tone="neutral">{t("fees.note")}</Notice>
      {Object.entries(data.fees).map(([fee, spec]) => {
        const rows = data.rows.filter((r) => r.key === fee || r.key.startsWith(`${fee}:`));
        return (
          <Card key={fee}>
            <CardHeader>
              <div><CardTitle>{t(`fees.names.${fee}`)}</CardTitle><p className="mt-1 font-mono text-[11px] text-fg-subtle">{fee}</p></div>
              <div className="flex items-center gap-2">
                {spec.implemented ? <Badge tone="positive">{t("fees.implemented")}</Badge> : <Badge>{t("fees.notImplemented")}</Badge>}
                {canManage && spec.implemented && <Button size="sm" variant="secondary" onClick={() => setEdit({ fee, network: "" })}>{t("fees.set")}</Button>}
              </div>
            </CardHeader>
            {!rows.length ? <CardContent><p className="text-sm text-fg-muted">{t("fees.noRows")}</p></CardContent> : (
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead><tr className="border-b border-border"><th className={th}>{t("fees.scope")}</th><th className={th}>{t("fees.amount")}</th><th className={th}>{t("fees.treasury")}</th><th className={th}>{t("fees.state")}</th><th className={th}>{t("fees.updated")}</th><th className={th} /></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} className="border-b border-border/60 last:border-0">
                      <td className={td}>{r.network ? <span className="capitalize">{r.network}</span> : t("fees.allNetworks")}</td>
                      <td className={`${td} tabular`}>{fmt(fee, r)}</td>
                      <td className={`${td} font-mono text-xs`}>{r.treasury && (data.allowedTreasuries ?? []).length > 0 && !(data.allowedTreasuries ?? []).includes(r.treasury) ? <span className="text-warning" data-testid="fee-treasury-not-allowed">{shortAddress(r.treasury, 6, 6)} · {t("fees.notAllowed")}</span> : r.treasury ? shortAddress(r.treasury, 6, 6) : data.envTreasury ? `${shortAddress(data.envTreasury, 6, 6)} (env)` : <span className="text-warning">{t("fees.noTreasury")}</span>}</td>
                      <td className={td}>{r.enabled ? <Badge tone="positive">{t("fees.on")}</Badge> : <Badge>{t("fees.off")}</Badge>}</td>
                      <td className={`${td} text-xs text-fg-muted`}>{new Date(r.updatedAt).toLocaleString(locale)}</td>
                      <td className={`${td} text-end`}>{canManage && spec.implemented && <Button size="sm" variant="ghost" onClick={() => setEdit({ fee, network: (r.network ?? "") as "" })}>{t("fees.edit")}</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </Card>
        );
      })}
      <FeeHistory />
      {edit && <FeeDialog fee={edit.fee} unit={data.fees[edit.fee].unit} initialNetwork={edit.network} rows={data.rows} envTreasury={data.envTreasury} allowed={data.allowedTreasuries ?? []} onClose={() => setEdit(null)} onDone={refresh} />}
    </div>
  );
}

function FeeDialog({ fee, unit, initialNetwork, rows, envTreasury, allowed, onClose, onDone }: { fee: string; unit: "lamports" | "bps"; initialNetwork: "" | "devnet" | "mainnet"; rows: Row[]; envTreasury: string | null; allowed: string[]; onClose: () => void; onDone: () => void }) {
  const confirm = useConfirm();
  const locked = allowed.length > 0;
  // Under the treasury lock a stored address outside the allow-list is not used by the server; start from the default.
  const usable = (tr: string | null | undefined) => (tr && (!locked || allowed.includes(tr)) ? tr : "");
  const t = useTranslations("admin");
  const [network, setNetwork] = useState(initialNetwork);
  const row = rows.find((r) => r.key === (network ? `${fee}:${network}` : fee));
  const [amount, setAmount] = useState(() => row ? (unit === "bps" ? String((row.bps ?? 0) / 100) : fromBaseUnits(row.lamports ?? "0", 9)) : "");
  const [treasury, setTreasury] = useState(usable(row?.treasury));
  const [enabled, setEnabled] = useState(row?.enabled ?? true);
  // Changing the scope edits a different row: show that row's own values, never the previous row's.
  function pickNetwork(n: typeof network) {
    const r = rows.find((x) => x.key === (n ? `${fee}:${n}` : fee));
    setNetwork(n);
    setAmount(r ? (unit === "bps" ? String((r.bps ?? 0) / 100) : fromBaseUnits(r.lamports ?? "0", 9)) : "");
    setTreasury(usable(r?.treasury));
    setEnabled(r?.enabled ?? true);
  }
  const otherTreasury = !!treasury && !!envTreasury && treasury !== envTreasury;
  const [busy, setBusy] = useState(false);
  async function save() {
    let base: string;
    try { base = unit === "bps" ? String(Math.round(Number(amount) * 100)) : toBaseUnits(amount || "0", 9).toString(); } catch (e) { toast.error((e as Error).message); return; }
    if (!(await confirm({ text: `${t("fees.confirm")}\n\n${t(`fees.names.${fee}`)} · ${network || t("fees.allNetworks")}: \u2068${unit === "bps" ? `${Number(base) / 100}%` : `${fromBaseUnits(base, 9)} SOL`}\u2069${enabled ? "" : ` · ${t("fees.off")}`}`, action: t("save") }))) return;
    setBusy(true);
    try { await api("/api/admin/fees", { method: "PUT", json: { fee, network: network || null, amount: base, treasury, enabled } }); toast.success(t("saved")); onDone(); onClose(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent title={t(`fees.names.${fee}`)} description={t("fees.dialogDesc")}>
        <div className="grid gap-4">
          <Field label={t("fees.scope")} htmlFor="f-net"><Select id="f-net" value={network} onChange={(e) => pickNetwork(e.target.value as typeof network)}><option value="">{t("fees.allNetworks")}</option><option value="devnet">Devnet</option><option value="mainnet">Mainnet</option></Select></Field>
          <Field label={unit === "bps" ? t("fees.percent") : t("fees.sol")} htmlFor="f-amt" hint={unit === "bps" ? t("fees.maxPct") : t("fees.maxSol")}><Input id="f-amt" inputMode="decimal" className="tabular" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} /></Field>
          {locked
            ? <Field label={t("fees.treasury")} htmlFor="f-tr" hint={t("fees.treasuryLocked")}><Select id="f-tr" className="font-mono text-xs" value={treasury} onChange={(e) => setTreasury(e.target.value)} data-testid="fee-treasury-select"><option value="">{t("fees.defaultTreasury", { env: envTreasury ? shortAddress(envTreasury, 6, 6) : "—" })}</option>{allowed.filter((a) => a !== envTreasury).map((a) => <option key={a} value={a}>{a}</option>)}</Select></Field>
            : <Field label={t("fees.treasury")} htmlFor="f-tr" hint={t("fees.treasuryHint")}><Input id="f-tr" className="font-mono text-xs" value={treasury} onChange={(e) => setTreasury(e.target.value.trim())} /></Field>}
          {otherTreasury && <p className="-mt-2 text-xs text-warning" data-testid="fee-treasury-differs">{t("fees.treasuryDiffers", { env: shortAddress(envTreasury!, 6, 6) })}</p>}
          {!enabled && <p className="-mt-2 text-xs text-warning" data-testid="fee-will-be-off">{t("fees.willBeOff")}</p>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[var(--accent)]" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />{t("fees.enabled")}</label>
          <div className="flex justify-end"><Button variant="metal" loading={busy} onClick={save}>{t("save")}</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type HistoryItem = { id: string; at: string; key: string; actor: string | null; meta: { before: { lamports: string | null; bps: number | null; treasury: string | null; enabled: boolean } | null; after: { lamports: string | null; bps: number | null; treasury: string | null; enabled: boolean } } | null };

/** Who changed which fee, when, from what to what (audit log). Fees already agreed by users are never changed retroactively. */
function FeeHistory() {
  const t = useTranslations("admin");
  const locale = useLocale();
  const { data, error, refresh } = useApi<{ items: HistoryItem[] }>("/api/admin/fees/history");
  const fmt = (v: { lamports: string | null; bps: number | null; treasury: string | null; enabled: boolean } | null | undefined) =>
    !v ? "—" : `${v.enabled ? "" : `${t("fees.off")} · `}${v.bps != null ? `${(v.bps / 100).toFixed(2)}%` : `${fromBaseUnits(v.lamports ?? "0", 9)} SOL`}${v.treasury ? ` → ${shortAddress(v.treasury, 4, 4)}` : ""}`;
  return (
    <Card>
      <CardHeader><div><CardTitle>{t("fees.history")}</CardTitle><p className="mt-1 text-xs text-fg-subtle">{t("fees.historyNote")}</p></div></CardHeader>
      {error ? <CardContent><ErrorState message={error.message} onRetry={refresh} /></CardContent> : !data ? <CardContent><Skeleton className="h-16" /></CardContent> : !data.items.length ? <CardContent><p className="text-sm text-fg-muted">{t("fees.noHistory")}</p></CardContent> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-border"><th className={th}>{t("fees.updated")}</th><th className={th}>{t("fees.scope")}</th><th className={th}>{t("fees.before")}</th><th className={th}>{t("fees.after")}</th><th className={th}>{t("fees.by")}</th></tr></thead>
            <tbody>
              {data.items.map((h) => (
                <tr key={h.id} className="border-b border-border/60 last:border-0">
                  <td className={`${td} whitespace-nowrap text-xs`}>{new Date(h.at).toLocaleString(locale)}</td>
                  <td className={`${td} font-mono text-xs`}>{h.key}</td>
                  <td className={`${td} text-xs text-fg-muted`} dir="ltr">{fmt(h.meta?.before)}</td>
                  <td className={`${td} text-xs`} dir="ltr">{fmt(h.meta?.after)}</td>
                  <td className={`${td} text-xs`}>{h.actor ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
