"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ErrorState, Skeleton } from "@/components/ui/misc";
import { StillNeeded } from "@/components/ui/still-needed";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";
import type { AdminTabProps } from "./shared";

type Role = { id: string; name: string; description: string | null; permissions: string[]; _count: { users: number } };

export function AdminRoles({ permissions }: AdminTabProps) {
  const t = useTranslations("admin");
  const { data, error, refresh } = useApi<{ roles: Role[]; allPermissions: string[]; presets?: Record<string, string[]> }>("/api/admin/roles");
  const canManage = permissions.includes("admin.roles.manage");
  const [creating, setCreating] = useState(false);
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-64" />;
  return (
    <div className="grid gap-4">
      {canManage && <div className="flex justify-end"><Button variant="metal" size="sm" onClick={() => setCreating(true)}><Plus /> {t("roles.create")}</Button></div>}
      <div className="grid gap-4 lg:grid-cols-2">{data.roles.map((r) => <RoleCard key={r.id + r.permissions.join()} role={r} all={data.allPermissions} preset={data.presets?.[r.name]} canManage={canManage} onDone={refresh} />)}</div>
      {creating && <CreateRole all={data.allPermissions} onClose={() => setCreating(false)} onDone={refresh} />}
    </div>
  );
}

function PermissionGrid({ all, value, onChange, disabled }: { all: string[]; value: Set<string>; onChange: (v: Set<string>) => void; disabled?: boolean }) {
  const t = useTranslations("admin");
  return (
    <div className="grid gap-1.5 sm:grid-cols-2">
      {all.map((p) => (
        <label key={p} className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={value.has(p)} disabled={disabled || p === "admin.access"} onChange={(e) => { const n = new Set(value); if (e.target.checked) n.add(p); else n.delete(p); onChange(n); }} />
          <span className={value.has(p) ? "" : "text-fg-muted"}>{t(`perm.${p.replace(/\./g, "_")}`)}</span>
        </label>
      ))}
    </div>
  );
}

/** Translated descriptions of the ready-made roles; custom roles show what their creator wrote. */
const PRESET_KEYS: Record<string, string> = { "Super Admin": "superAdmin", Moderator: "moderator", Support: "support", Finance: "finance" };

function RoleCard({ role, all, preset, canManage, onDone }: { role: Role; all: string[]; preset?: string[]; canManage: boolean; onDone: () => void }) {
  const t = useTranslations("admin");
  const confirm = useConfirm();
  const [sel, setSel] = useState(() => new Set(role.permissions));
  const [busy, setBusy] = useState(false);
  const locked = role.name === "Super Admin";
  const dirty = sel.size !== role.permissions.length || role.permissions.some((p) => !sel.has(p));
  const presetKey = PRESET_KEYS[role.name];
  // Saved permissions differ from the ready-made preset (e.g. the role was created before the preset changed).
  const offPreset = !!preset && (preset.length !== role.permissions.length || preset.some((p) => !role.permissions.includes(p)));
  const selIsPreset = !!preset && preset.length === sel.size && preset.every((p) => sel.has(p));
  async function save() {
    setBusy(true);
    try { await api(`/api/admin/roles/${role.id}`, { method: "PATCH", json: { permissions: [...sel] } }); toast.success(t("saved")); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  async function remove() {
    if (!(await confirm({ text: t("roles.confirmDelete"), action: t("roles.delete"), danger: true }))) return;
    try { await api(`/api/admin/roles/${role.id}`, { method: "DELETE" }); toast.success(t("roles.deleted")); onDone(); } catch (e) { toast.error((e as Error).message); }
  }
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">{role.name}{presetKey && <Badge>{t("roles.readyMade")}</Badge>}</CardTitle>
          {presetKey ? <p className="mt-1 text-xs text-fg-muted">{t(`roles.preset.${presetKey}`)}</p> : role.description && <p className="mt-1 text-xs text-fg-muted">{role.description}</p>}
        </div>
        <Badge>{t("roles.members", { n: role._count.users })}</Badge>
      </CardHeader>
      <CardContent className="grid gap-4">
        <PermissionGrid all={all} value={sel} onChange={setSel} disabled={!canManage || locked} />
        {locked && <p className="text-[11px] text-fg-subtle">{t("roles.locked")}</p>}
        {offPreset && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/5 p-2.5 text-xs" data-testid="role-off-preset">
            <span>{t("roles.offPreset")}</span>
            {canManage && <Button size="sm" variant="outline" disabled={selIsPreset} onClick={() => setSel(new Set(preset))}>{t("roles.usePreset")}</Button>}
          </div>
        )}
        {canManage && !locked && (
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={remove} aria-label={t("roles.delete")}><Trash2 /></Button>
            <Button size="sm" variant="metal" disabled={!dirty} loading={busy} onClick={save}>{t("save")}</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CreateRole({ all, onClose, onDone }: { all: string[]; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("admin");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sel, setSel] = useState(() => new Set(["admin.access"]));
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    try { await api("/api/admin/roles", { method: "POST", json: { name, description: description || undefined, permissions: [...sel] } }); toast.success(t("saved")); onDone(); onClose(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={t("roles.create")} className="max-w-xl">
        <div className="grid gap-4">
          <Field label={t("roles.name")} htmlFor="r-name"><Input id="r-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={t("roles.description")} htmlFor="r-desc"><Input id="r-desc" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          <PermissionGrid all={all} value={sel} onChange={setSel} />
          <StillNeeded items={[[name.trim().length < 2, t("roles.name"), 2]]} />
          <div className="flex justify-end"><Button variant="metal" loading={busy} disabled={name.trim().length < 2} onClick={create}>{t("roles.create")}</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
