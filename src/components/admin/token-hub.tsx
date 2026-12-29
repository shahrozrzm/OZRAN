"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Eye, Hexagon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { HubLaunchChecks } from "@/components/ozran/trade-box";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import type { OzrnState } from "@/lib/ozrn";
import { ANNOUNCEMENT_STAGES, type AnnouncementStage } from "@/lib/site-content";
import { HUB_OPTIONAL, type HubSettings } from "@/lib/token-hub";
import type { AdminTabProps } from "./shared";

/** The $OZRN page: progress note, optional sections and, to read only, the launch checks. */
export function AdminTokenHub({ permissions }: AdminTabProps) {
  const { data, error, refresh, setData } = useApi<HubSettings>("/api/admin/token-hub");
  if (error && !data) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-96" />;
  return <div className="grid grid-cols-1 gap-6"><HubForm key={JSON.stringify(data)} saved={data} canManage={permissions.includes("admin.settings.manage")} onSaved={setData} /><TokenState /></div>;
}

function HubForm({ saved, canManage, onSaved }: { saved: HubSettings; canManage: boolean; onSaved: (s: HubSettings) => void }) {
  const t = useTranslations("admin.tokenHub");
  const o = useTranslations("official");
  const h = useTranslations("ozrn");
  const [hidden, setHidden] = useState(new Set(saved.hidden));
  const [stage, setStage] = useState<AnnouncementStage | "">(saved.progress?.stage ?? "");
  const [note, setNote] = useState(saved.progress?.note ?? "");
  const [busy, setBusy] = useState(false);
  const ready = !stage || note.trim().length >= 3;
  async function save() {
    setBusy(true);
    try {
      onSaved(await api<HubSettings>("/api/admin/token-hub", { method: "PUT", json: { hidden: [...hidden], progress: stage ? { stage, note: note.trim() } : null } }));
      toast.success(t("saved"));
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Card data-testid="admin-token-hub">
      <CardHeader><CardTitle className="flex items-center gap-2"><Hexagon className="size-4" /> {t("title")}</CardTitle><Link href="/ozran" className="inline-flex items-center gap-1 text-sm text-accent hover:underline"><Eye className="size-3.5" /> {t("open")}</Link></CardHeader>
      <CardContent className="grid gap-5">
        <Notice tone="warning">{t("limits")}</Notice>
        <div className="grid gap-3">
          <label className="grid gap-1.5 text-sm">{t("progress")}
            <select className="h-10 max-w-xs rounded-lg border border-border bg-surface px-2 text-sm text-fg" value={stage} disabled={!canManage} onChange={(e) => setStage(e.target.value as AnnouncementStage | "")} data-testid="hub-stage">
              <option value="">{t("noProgress")}</option>{ANNOUNCEMENT_STAGES.map((s) => <option key={s} value={s}>{o(`stage.${s}`)}</option>)}
            </select></label>
          {stage && <label className="grid gap-1.5 text-sm">{t("note")}<Textarea rows={2} maxLength={280} value={note} disabled={!canManage} onChange={(e) => setNote(e.target.value)} data-testid="hub-note" /></label>}
        </div>
        <fieldset className="grid gap-2" disabled={!canManage}>
          <legend className="mb-2 text-sm">{t("sections")}</legend>
          {HUB_OPTIONAL.map((s) => (
            <label key={s} className="flex min-h-10 items-center gap-3 rounded-xl border border-border px-3 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={!hidden.has(s)} data-testid={`hub-show-${s}`} onChange={(e) => { const n = new Set(hidden); if (e.target.checked) n.delete(s); else n.add(s); setHidden(n); }} />
              {s === "tokenomics" ? h("tokenomicsTitle") : h(`nav.${s}`)}
            </label>
          ))}
        </fieldset>
        {canManage && <StillNeeded items={[[!ready, t("note"), 3]]} />}
        {canManage && <Button className="justify-self-start" loading={busy} disabled={!ready} onClick={save} data-testid="hub-save">{t("save")}</Button>}
      </CardContent>
    </Card>
  );
}

function TokenState() {
  const t = useTranslations("admin.content");
  const { data, error, refresh } = useApi<OzrnState>("/api/platform/ozrn");
  return (
    <section className="grid gap-4">
      <h2 className="font-display text-lg font-semibold">{t("tokenTitle")}</h2>
      <p className="text-sm text-fg-muted">{t("tokenNote")}</p>
      {error && !data ? <ErrorState message={error.message} onRetry={refresh} /> : !data ? <Skeleton className="h-40" /> : <HubLaunchChecks state={data} />}
    </section>
  );
}
