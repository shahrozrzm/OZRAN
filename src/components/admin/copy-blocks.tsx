"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Ban, Trash2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import { th, td, type AdminTabProps } from "./shared";

type Row = { id: string; kind: "leader" | "mint"; value: string; network: "devnet" | "mainnet" | null; reason: string; createdAt: string };

/** Copy-trading block-list: listed leaders and tokens are never bought by the automated executor. Sells stay allowed. */
export function AdminCopyBlocks({ permissions }: AdminTabProps) {
  const t = useTranslations("admin.copyBlocks");
  const locale = useLocale();
  const canManage = permissions.includes("admin.settings.manage");
  const { data, error, refresh } = useApi<{ rows: Row[] }>("/api/admin/copy-blocks");
  const confirm = useConfirm();
  const [kind, setKind] = useState<"mint" | "leader">("mint");
  const [network, setNetwork] = useState<"" | "devnet" | "mainnet">("");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function add(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      await api("/api/admin/copy-blocks", { method: "POST", json: { kind, value: value.trim(), network: network || null, reason: reason.trim() } });
      toast.success(t("added")); setValue(""); setReason(""); refresh();
    } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  }
  async function remove(r: Row) {
    if (!(await confirm({ text: t("confirmRemove", { value: r.value }), action: t("remove"), danger: true }))) return;
    try { await api(`/api/admin/copy-blocks/${r.id}`, { method: "DELETE" }); toast.success(t("removed")); refresh(); }
    catch (err) { toast.error((err as Error).message); }
  }
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  return (
    <div className="grid gap-4">
      <Notice tone="neutral">{t("note")}</Notice>
      {canManage && (
        <Card>
          <CardContent className="p-5">
            <form onSubmit={add} className="grid gap-3 sm:grid-cols-[auto_auto_1fr]">
              <Select aria-label={t("kind")} value={kind} onChange={(e) => setKind(e.target.value as "mint" | "leader")}>
                <option value="mint">{t("kindMint")}</option>
                <option value="leader">{t("kindLeader")}</option>
              </Select>
              <Select aria-label={t("network")} value={network} onChange={(e) => setNetwork(e.target.value as "" | "devnet" | "mainnet")}>
                <option value="">{t("allNetworks")}</option>
                <option value="devnet">Devnet</option>
                <option value="mainnet">Mainnet</option>
              </Select>
              <Input dir="ltr" required aria-label={t("address")} placeholder={t("address")} value={value} onChange={(e) => setValue(e.target.value)} className="font-mono" />
              <Input required minLength={3} maxLength={200} aria-label={t("reason")} placeholder={t("reason")} value={reason} onChange={(e) => setReason(e.target.value)} className="sm:col-span-2" />
              <Button type="submit" loading={busy}><Ban /> {t("add")}</Button>
            </form>
          </CardContent>
        </Card>
      )}
      {!data ? <Skeleton className="h-40" /> : !data.rows.length ? <EmptyState icon={<Ban className="size-5" />} title={t("none")} /> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className={th}>{t("kind")}</th><th className={th}>{t("address")}</th><th className={th}>{t("network")}</th><th className={th}>{t("reason")}</th><th className={th}>{t("date")}</th><th className={th} /></tr></thead>
            <tbody className="divide-y divide-border">
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}><Badge tone="warning">{r.kind === "mint" ? t("kindMint") : t("kindLeader")}</Badge></td>
                  <td className={`${td} font-mono text-xs break-all`} dir="ltr">{r.value}</td>
                  <td className={td}>{r.network ?? t("allNetworks")}</td>
                  <td className={td}>{r.reason}</td>
                  <td className={`${td} text-fg-subtle`}>{new Date(r.createdAt).toLocaleDateString(locale)}</td>
                  <td className={td}>{canManage && <Button size="sm" variant="ghost" aria-label={t("remove")} onClick={() => remove(r)}><Trash2 /></Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
