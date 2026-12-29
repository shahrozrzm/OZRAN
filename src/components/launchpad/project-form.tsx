"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ImagePlus, Loader2, Plus, Trash2 } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/misc";
import { formatNumber } from "@/lib/utils";
import { api, ClientApiError } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-fetch";
import type { ProjectView } from "./types";

type Form = {
  name: string; tokenName: string; tokenSymbol: string; tokenMint: string; network: "devnet" | "mainnet"; description: string;
  logoUrl: string; bannerUrl: string; website: string; twitter: string; telegram: string; discord: string; whitepaper: string;
  tokenomics: { label: string; percent: string }[];
  roadmap: { title: string; quarter: string; description: string }[];
  team: { name: string; role: string; link: string }[];
};
const fromProject = (p?: ProjectView): Form => ({
  name: p?.name ?? "", tokenName: p?.tokenName ?? "", tokenSymbol: p?.tokenSymbol ?? "", tokenMint: p?.tokenMint ?? "", network: p?.network ?? "devnet",
  description: p?.description ?? "", logoUrl: p?.logoUrl ?? "", bannerUrl: p?.bannerUrl ?? "", website: p?.website ?? "", twitter: p?.twitter ?? "",
  telegram: p?.telegram ?? "", discord: p?.discord ?? "", whitepaper: p?.whitepaper ?? "",
  tokenomics: (p?.tokenomics ?? []).map((x) => ({ label: x.label, percent: String(x.percent) })),
  roadmap: (p?.roadmap ?? []).map((x) => ({ title: x.title, quarter: x.quarter ?? "", description: x.description ?? "" })),
  team: (p?.team ?? []).map((x) => ({ name: x.name, role: x.role ?? "", link: x.link ?? "" })),
});
type MyToken = { id: string; mint: string; network: "devnet" | "mainnet"; name: string; symbol: string };

export function ProjectForm({ project }: { project?: ProjectView }) {
  const t = useTranslations("launchpad");
  const locale = useLocale();
  const tc = useTranslations("common");
  const router = useRouter();
  const [f, setF] = useState<Form>(() => fromProject(project));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const tokens = useApi<{ tokens: MyToken[] }>("/api/tokens");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));
  const total = f.tokenomics.reduce((s, x) => s + (Number(x.percent) || 0), 0);
  const approved = project?.status === "APPROVED";

  const [uploading, setUploading] = useState<string | null>(null);
  async function upload(k: "logoUrl" | "bannerUrl", file: File) {
    setUploading(k);
    const fd = new FormData(); fd.append("file", file);
    try { set(k, (await api<{ url: string }>("/api/uploads", { method: "POST", body: fd })).url); } catch (e) { toast.error((e as Error).message); } finally { setUploading(null); }
  }

  async function save() {
    setBusy(true); setErrors({});
    const body = {
      ...f,
      tokenomics: f.tokenomics.filter((x) => x.label.trim()).map((x) => ({ label: x.label, percent: Number(x.percent) || 0 })),
      roadmap: f.roadmap.filter((x) => x.title.trim()),
      team: f.team.filter((x) => x.name.trim()),
    };
    try {
      const r = project
        ? await api<{ project: ProjectView }>(`/api/projects/${project.id}`, { method: "PATCH", json: body })
        : await api<{ project: ProjectView }>("/api/projects", { method: "POST", json: body });
      toast.success(t("saved"));
      router.push(`/app/launchpad/${r.project.slug}`);
    } catch (e) {
      if (e instanceof ClientApiError && Array.isArray(e.details)) {
        const fe: Record<string, string> = {};
        for (const d of e.details as { path: string; message: string }[]) fe[d.path.split(".")[0]] ??= d.message;
        setErrors(fe);
      }
      toast.error((e as Error).message);
    } finally { setBusy(false); }
  }

  const text = (k: keyof Form, label: string, opts: { placeholder?: string; hint?: string } = {}) => (
    <Field label={label} htmlFor={`pf-${k}`} error={errors[k]} hint={opts.hint}>
      <Input id={`pf-${k}`} value={f[k] as string} placeholder={opts.placeholder} onChange={(e) => set(k, e.target.value as never)} />
    </Field>
  );

  return (
    <div className="grid gap-6">
      {approved && <Notice tone="warning">{t("editResetsReview")}</Notice>}
      <Card>
        <CardHeader><CardTitle>{t("sections.basics")}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {text("name", t("fields.name"))}
          <Field label={t("network")} htmlFor="pf-network"><Select id="pf-network" value={f.network} onChange={(e) => set("network", e.target.value as Form["network"])}><option value="devnet">Devnet</option><option value="mainnet">Mainnet</option></Select></Field>
          {text("tokenName", t("fields.tokenName"))}
          {text("tokenSymbol", t("fields.tokenSymbol"))}
          <Field label={t("fields.tokenMint")} htmlFor="pf-tokenMint" error={errors.tokenMint} hint={t("fields.tokenMintHint")} className="md:col-span-2">
            <div className="flex gap-2">
              <Input id="pf-tokenMint" value={f.tokenMint} onChange={(e) => set("tokenMint", e.target.value.trim())} className="font-mono" placeholder={t("optional")} />
              {!!tokens.data?.tokens.length && (
                <Select aria-label={t("fields.pickToken")} className="w-48" value="" onChange={(e) => { const tk = tokens.data!.tokens.find((x) => x.id === e.target.value); if (tk) setF((s) => ({ ...s, tokenMint: tk.mint, network: tk.network, tokenName: s.tokenName || tk.name, tokenSymbol: s.tokenSymbol || tk.symbol })); }}>
                  <option value="">{t("fields.pickToken")}</option>
                  {tokens.data.tokens.map((tk) => <option key={tk.id} value={tk.id}>{tk.symbol} · {tk.network}</option>)}
                </Select>
              )}
            </div>
          </Field>
          <Field label={t("fields.description")} htmlFor="pf-description" error={errors.description} hint={`${formatNumber(f.description.length, locale)} / ${formatNumber(5000, locale)}`} className="md:col-span-2">
            <Textarea id="pf-description" rows={6} value={f.description} onChange={(e) => set("description", e.target.value)} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t("sections.media")}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {(["logoUrl", "bannerUrl"] as const).map((k) => (
            <Field key={k} label={t(`fields.${k}`)} htmlFor={`pf-${k}`} error={errors[k]} hint={t("imageHint")}>
              <div className="flex gap-2">
                <Input id={`pf-${k}`} value={f[k]} onChange={(e) => set(k, e.target.value.trim())} placeholder="https://" />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:border-border-strong">
                  {uploading === k ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}<span className="sr-only">{t("upload")}</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={!!uploading} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(k, file); }} />
                </label>
              </div>
            </Field>
          ))}
          {text("website", t("fields.website"), { placeholder: "https://" })}
          {text("whitepaper", t("fields.whitepaper"), { placeholder: "https://" })}
          {text("twitter", "X", { placeholder: "https://x.com/…" })}
          {text("telegram", "Telegram", { placeholder: "https://t.me/…" })}
          {text("discord", "Discord", { placeholder: "https://discord.gg/…" })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("sections.tokenomics")}</CardTitle>
          <span className={`tabular text-sm ${f.tokenomics.length && Math.abs(total - 100) > 0.01 ? "text-warning" : "text-fg-muted"}`}>{t("totalPct", { pct: formatNumber(total, locale, { maxFrac: 2 }) })}</span>
        </CardHeader>
        <CardContent className="grid gap-3">
          {errors.tokenomics && <p className="text-sm text-negative">{errors.tokenomics}</p>}
          {f.tokenomics.map((row, i) => (
            <div key={i} className="flex gap-2">
              <Input aria-label={t("fields.label")} placeholder={t("fields.label")} value={row.label} onChange={(e) => set("tokenomics", f.tokenomics.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
              <Input aria-label="%" inputMode="decimal" className="w-28 tabular" placeholder="%" value={row.percent} onChange={(e) => set("tokenomics", f.tokenomics.map((x, j) => j === i ? { ...x, percent: e.target.value.replace(/[^\d.]/g, "") } : x))} />
              <Button variant="ghost" size="icon" aria-label={tc("remove")} onClick={() => set("tokenomics", f.tokenomics.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          {f.tokenomics.length < 12 && <Button variant="secondary" size="sm" className="justify-self-start" onClick={() => set("tokenomics", [...f.tokenomics, { label: "", percent: "" }])}><Plus /> {t("addRow")}</Button>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t("sections.roadmap")}</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          {f.roadmap.map((row, i) => (
            <div key={i} className="grid gap-2 rounded-xl border border-border p-3 md:grid-cols-[1fr_140px_auto]">
              <Input aria-label={t("fields.milestone")} placeholder={t("fields.milestone")} value={row.title} onChange={(e) => set("roadmap", f.roadmap.map((x, j) => j === i ? { ...x, title: e.target.value } : x))} />
              <Input aria-label={t("fields.quarter")} placeholder="Q1 2027" value={row.quarter} onChange={(e) => set("roadmap", f.roadmap.map((x, j) => j === i ? { ...x, quarter: e.target.value } : x))} />
              <Button variant="ghost" size="icon" aria-label={tc("remove")} onClick={() => set("roadmap", f.roadmap.filter((_, j) => j !== i))}><Trash2 /></Button>
              <Textarea aria-label={tc("description")} rows={2} className="md:col-span-3" value={row.description} onChange={(e) => set("roadmap", f.roadmap.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} />
            </div>
          ))}
          {f.roadmap.length < 20 && <Button variant="secondary" size="sm" className="justify-self-start" onClick={() => set("roadmap", [...f.roadmap, { title: "", quarter: "", description: "" }])}><Plus /> {t("addRow")}</Button>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t("sections.team")}</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          <p className="text-xs text-fg-subtle">{t("teamNote")}</p>
          {f.team.map((row, i) => (
            <div key={i} className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_auto]">
              <Input aria-label={t("fields.memberName")} placeholder={t("fields.memberName")} value={row.name} onChange={(e) => set("team", f.team.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
              <Input aria-label={t("fields.role")} placeholder={t("fields.role")} value={row.role} onChange={(e) => set("team", f.team.map((x, j) => j === i ? { ...x, role: e.target.value } : x))} />
              <Input aria-label={t("fields.link")} placeholder="https://" value={row.link} onChange={(e) => set("team", f.team.map((x, j) => j === i ? { ...x, link: e.target.value } : x))} />
              <Button variant="ghost" size="icon" aria-label={tc("remove")} onClick={() => set("team", f.team.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          {f.team.length < 30 && <Button variant="secondary" size="sm" className="justify-self-start" onClick={() => set("team", [...f.team, { name: "", role: "", link: "" }])}><Plus /> {t("addRow")}</Button>}
        </CardContent>
      </Card>

      <div className="flex justify-end gap-3">
        <Button variant="ghost" onClick={() => router.back()}>{tc("cancel")}</Button>
        <Button variant="metal" loading={busy} onClick={save}>{project ? t("saveChanges") : t("saveDraft")}</Button>
      </div>
    </div>
  );
}
