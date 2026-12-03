"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ScrollText } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { CsvButton, Pager, th, td } from "./shared";

type Row = { id: string; action: string; category: string; severity: string; actorId: string | null; actor: { profile: { displayName: string | null } | null } | null; targetType: string | null; targetId: string | null; ipAddress: string | null; meta: unknown; createdAt: string };
const SEV: Record<string, "neutral" | "warning" | "negative"> = { info: "neutral", warning: "warning", critical: "negative" };

export function AdminAudit() {
  const t = useTranslations("admin");
  const locale = useLocale();
  const [f, setF] = useState({ category: "", severity: "", action: "" });
  const [page, setPage] = useState(1);
  const filt = Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim()));
  const { data, error, refresh } = useApi<{ items: Row[]; total: number; pageSize: number }>(`/api/admin/audit?${new URLSearchParams({ ...filt, page: String(page) })}`);
  const set = (k: keyof typeof f, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
        <Select aria-label={t("audit.category")} className="w-40" value={f.category} onChange={(e) => set("category", e.target.value)}><option value="">{t("audit.allCategories")}</option>{["auth", "admin", "config", "security", "tx", "user"].map((c) => <option key={c} value={c}>{c}</option>)}</Select>
        <Select aria-label={t("audit.severity")} className="w-36" value={f.severity} onChange={(e) => set("severity", e.target.value)}><option value="">{t("audit.allSeverities")}</option>{["info", "warning", "critical"].map((c) => <option key={c} value={c}>{c}</option>)}</Select>
        <Input aria-label={t("audit.action")} placeholder={t("audit.action")} className="w-56" value={f.action} onChange={(e) => set("action", e.target.value)} />
        <div className="ms-auto"><CsvButton href={`/api/admin/audit?${new URLSearchParams({ ...filt, format: "csv" })}`} /></div>
      </div>
      {error ? <div className="p-5"><ErrorState message={error.message} onRetry={refresh} /></div> : !data ? <div className="p-5"><Skeleton className="h-64" /></div> : !data.items.length ? <div className="p-5"><EmptyState icon={<ScrollText className="size-5" />} title={t("none")} /></div> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-border"><th className={th}>{t("audit.time")}</th><th className={th}>{t("audit.action")}</th><th className={th}>{t("audit.actor")}</th><th className={th}>{t("audit.target")}</th><th className={th}>{t("audit.details")}</th></tr></thead>
              <tbody>
                {data.items.map((a) => (
                  <tr key={a.id} className="border-b border-border/60 align-top last:border-0">
                    <td className={`${td} whitespace-nowrap text-xs text-fg-muted`}>{new Date(a.createdAt).toLocaleString(locale)}</td>
                    <td className={td}><p className="font-mono text-xs">{a.action}</p><div className="mt-1 flex gap-1"><Badge>{a.category}</Badge>{a.severity !== "info" && <Badge tone={SEV[a.severity]}>{a.severity}</Badge>}</div></td>
                    <td className={`${td} text-xs`}>{a.actor?.profile?.displayName ?? (a.actorId ? <span className="font-mono">{a.actorId.slice(0, 10)}…</span> : t("audit.system"))}</td>
                    <td className={`${td} text-xs`}>{a.targetType ? <><span>{a.targetType}</span><p className="font-mono text-[11px] text-fg-subtle">{a.targetId}</p></> : "—"}</td>
                    <td className={`${td} max-w-sm`}>{a.meta ? <code className="line-clamp-3 break-all text-[11px] text-fg-muted">{JSON.stringify(a.meta)}</code> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </>
      )}
    </Card>
  );
}
