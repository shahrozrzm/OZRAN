"use client";
import { useMounted } from "@/lib/client/use-mounted";
import { PushSetting } from "@/components/notifications/push-setting";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useSearchParams } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { toast } from "sonner";
import { ArrowLeftRight, Bell, Trash2, Star, Languages, Link2, Lock, LogOut, Monitor, Palette, ShieldAlert, ShieldCheck, KeyRound, Sparkles, Info, RotateCcw, UserRound, Wallet } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Address, ErrorState, Notice, Skeleton, Switch, TabsContent } from "@/components/ui/misc";
import { SideTabs } from "@/components/ui/side-tabs";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { RequireAuth } from "@/components/auth/require-auth";
import { useAuth } from "@/components/providers/auth-provider";
import { usePreferences } from "@/components/providers/preferences-provider";
import { CHART_MODES, DEFAULT_TIMEFRAMES } from "@/lib/chart-prefs";
import { CURRENCIES, type Currency } from "@/lib/currencies";
import { DEFAULT_FX, FX_PALETTES, FX_QUALITIES, FX_SCENES, type FxPalette } from "@/lib/fx-prefs";
import { useNetwork } from "@/components/providers/network-provider";
import { useWalletSignIn } from "@/components/shell/wallet-button";
import { LANGUAGE_NAMES, useChangeLocale } from "@/components/shell/controls";
import { locales } from "@/i18n/routing";
import { api } from "@/lib/client/api";
import { attempt } from "@/lib/client/attempt";
import { forgetAccount } from "@/lib/client/account-device";
import { useApi } from "@/lib/client/use-fetch";
import { cn, shortAddress, timeAgo } from "@/lib/utils";

type Settings = Record<string, string | number | boolean>;

function useServerSettings() {
  const { user } = useAuth();
  const { data, error, refresh, setData } = useApi<{ settings: Settings }>(user ? "/api/me/settings" : null);
  const t = useTranslations("settings");
  const save = async (patch: Settings) => {
    if (!user) return;
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, data?.settings[k as keyof Settings]])) as Settings;
    setData((d) => (d ? { settings: { ...d.settings, ...patch } } : d));
    try {
      await api("/api/me/settings", { method: "PATCH", json: patch });
      toast.success(t("saved"));
    } catch (e) {
      setData((d) => (d ? { settings: { ...d.settings, ...before } } : d)); // the switch shows what is saved
      toast.error((e as Error).message);
    }
  };
  return { settings: data?.settings ?? null, error, refresh, save, signedIn: !!user };
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border py-4 last:border-0">
      <div className="min-w-[min(14rem,100%)] flex-1"><p className="text-sm font-medium">{title}</p>{hint && <p className="mt-0.5 text-xs text-fg-muted">{hint}</p>}</div>
      <div className="max-w-full">{children}</div>
    </div>
  );
}

function AccountTab() {
  const t = useTranslations("settings.account");
  const tc = useTranslations("common");
  const { user, refresh } = useAuth();
  const router = useRouter();
  const { data: me, error: meError, refresh: readMe } = useApi<{ accounts: { provider: string; email: string | null }[] }>(user ? "/api/me" : null);
  const [form, setForm] = useState({ displayName: "", username: "", bio: "", avatarUrl: "" });
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- form is re-seeded when the server user record changes (after save/refresh)
    if (user) setForm({ displayName: user.displayName ?? "", username: user.username ?? "", bio: user.bio ?? "", avatarUrl: user.avatarUrl ?? "" });
  }, [user]);
  if (!user) return null;
  const google = me?.accounts.find((a) => a.provider === "google");

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      await api("/api/me/profile", { method: "PATCH", json: form });
      await refresh();
      toast.success(tc("saved"));
    } catch (e) {
      const d = (e as { details?: { path: string; message: string }[] }).details;
      if (Array.isArray(d)) setErrors(Object.fromEntries(d.map((x) => [x.path, x.message])));
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle>{t("profile")}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label={t("displayName")} htmlFor="dn" error={errors.displayName}><Input id="dn" value={form.displayName} maxLength={64} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></Field>
          <Field label={t("username")} htmlFor="un" hint={t("usernameHint")} error={errors.username}><Input id="un" value={form.username} maxLength={24} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })} dir="ltr" /></Field>
          <Field label={t("avatar")} htmlFor="av" hint={t("avatarHint")} error={errors.avatarUrl} className="sm:col-span-2"><Input id="av" value={form.avatarUrl} onChange={(e) => setForm({ ...form, avatarUrl: e.target.value })} placeholder="https://" dir="ltr" /></Field>
          <Field label={t("bio")} htmlFor="bio" error={errors.bio} className="sm:col-span-2"><Textarea id="bio" value={form.bio} maxLength={280} onChange={(e) => setForm({ ...form, bio: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Button onClick={save} loading={busy}>{tc("save")}</Button></div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><div><CardTitle>{t("connected")}</CardTitle><CardDescription className="mt-1">{t("recoveryBody")}</CardDescription></div></CardHeader>
        <CardContent className="space-y-2">
          <div className="flex items-center justify-between rounded-xl border border-border px-4 py-3">
            <div><p className="text-sm font-medium">{t("email")}</p><p className="text-xs text-fg-muted">{user.email ?? t("noEmail")}</p></div>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-border px-4 py-3">
            <div><p className="text-sm font-medium">{t("google")}</p><p className="text-xs text-fg-muted">{google ? google.email : me ? t("notLinked") : meError ? tc("unavailable") : tc("loading")}</p></div>
            {!me ? meError && <Button size="sm" variant="secondary" onClick={() => void readMe()}>{tc("retry")}</Button> : google ? <Badge tone="positive">{t("linked")}</Badge> : <Button size="sm" variant="secondary" asChild><a href="/api/auth/google?mode=link"><Link2 /> {t("linkGoogle")}</a></Button>}
          </div>
        </CardContent>
      </Card>
      <Card className="border-negative/30">
        <CardHeader><div><CardTitle className="text-negative">{t("danger")}</CardTitle><CardDescription className="mt-1">{t("dangerBody")}</CardDescription></div></CardHeader>
        <CardContent><Button variant="danger" onClick={() => setDel(true)}><Trash2 /> {t("deleteAccount")}</Button></CardContent>
      </Card>
      <Dialog open={del} onOpenChange={(o) => !deleting && setDel(o)}>
        <DialogContent title={t("deleteAccount")} description={t("deleteConfirm")}>
          <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE" dir="ltr" />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" disabled={deleting} onClick={() => setDel(false)}>{tc("cancel")}</Button>
            <Button variant="danger" loading={deleting} disabled={confirm !== "DELETE"} onClick={async () => {
              setDeleting(true);
              try { await api("/api/me", { method: "DELETE", json: { confirm } }); forgetAccount(); await refresh(); router.replace("/"); } catch (e) { toast.error((e as Error).message); } finally { setDeleting(false); }
            }}>{tc("delete")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function WalletTab({ save }: { save: (p: Settings) => void }) {
  const t = useTranslations("settings.wallet");
  const tp = useTranslations("profile");
  const tc = useTranslations("common");
  const tn = useTranslations("network");
  const { user, refresh } = useAuth();
  const { publicKey } = useWallet();
  const { network, setNetwork, mainnetEnabled } = useNetwork();
  const link = useWalletSignIn();
  const confirm = useConfirm();
  if (!user) return null;
  const current = publicKey?.toBase58();
  const alreadyLinked = !!current && user.wallets.some((w) => w.address === current);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><div><CardTitle>{t("title")}</CardTitle><CardDescription className="mt-1">{t("linkHint")}</CardDescription></div>
          <Button size="sm" variant="secondary" disabled={!current || alreadyLinked} loading={link.busy} onClick={async () => { if (await link.run("link")) await refresh(); }}>
            <Link2 /> {alreadyLinked ? t("alreadyLinked") : t("linkCurrent")}
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {user.wallets.length === 0 && <p className="text-sm text-fg-muted">{t("noWallets")}</p>}
          {user.wallets.map((w) => (
            <div key={w.id} className="flex flex-col gap-3 rounded-xl border border-border p-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <input defaultValue={w.label ?? ""} placeholder={t("label")} maxLength={48} className="w-full bg-transparent text-sm font-medium outline-none placeholder:text-fg-subtle"
                  onBlur={async (e) => { if (e.target.value !== (w.label ?? "")) await attempt(async () => { await api(`/api/me/wallets/${w.id}`, { method: "PATCH", json: { label: e.target.value } }); toast.success(tc("saved")); void refresh(); }); }} />
                <Address value={w.address} head={6} tail={6} />
              </div>
              <div className="flex gap-2">
                {w.isDefault ? <Badge tone="accent"><Star /> {tp("default")}</Badge> : (
                  <Button size="sm" variant="ghost" onClick={() => attempt(async () => { await api(`/api/me/wallets/${w.id}`, { method: "PATCH", json: { isDefault: true } }); void refresh(); })}>{t("makeDefault")}</Button>
                )}
                <Button size="sm" variant="ghost" className="text-negative" onClick={async () => {
                  if (!(await confirm({ text: t("unlinkConfirm", { wallet: `\u2066${shortAddress(w.address)}\u2069` }), action: t("unlink"), danger: true }))) return;
                  try { await api(`/api/me/wallets/${w.id}`, { method: "DELETE" }); toast.success(tc("saved")); void refresh(); } catch (e) { toast.error((e as Error).message); }
                }}>{t("unlink")}</Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <Row title={t("defaultNetwork")}>
            <Select aria-label={t("defaultNetwork")} value={network} onChange={async (e) => {
              const v = e.target.value as "devnet" | "mainnet";
              if (v === "mainnet" && !(await confirm({ text: tn("switchToMainnetBody"), action: tn("confirmMainnet") }))) return;
              setNetwork(v);
              save({ defaultNetwork: v });
            }} className="w-40">
              <option value="devnet">Devnet</option>
              <option value="mainnet" disabled={!mainnetEnabled}>Mainnet</option>
            </Select>
          </Row>
        </CardContent>
      </Card>
    </div>
  );
}

function SecurityTab() {
  const t = useTranslations("settings.security");
  const locale = useLocale();
  const { refresh: refreshAuth } = useAuth();
  const sessions = useApi<{ sessions: { id: string; method: string; userAgent: string | null; ipAddress: string | null; lastSeenAt: string; current: boolean }[] }>("/api/me/sessions");
  const history = useApi<{ events: { id: string; method: string; success: boolean; reason: string | null; ipAddress: string | null; userAgent: string | null; newDevice: boolean; createdAt: string }[] }>("/api/me/login-history");
  const ua = (s: string | null) => (s ?? "").replace(/\(.*?\)/g, "").split(" ").filter((x) => /Chrome|Firefox|Safari|Edg/.test(x)).slice(-1)[0] ?? (s ?? "—").slice(0, 40);

  return (
    <div className="space-y-4">
      <Notice tone="signal" icon={<KeyRound />}>{t("keys")}</Notice>
      <Card>
        <CardHeader><CardTitle>{t("sessions")}</CardTitle>
          <Button size="sm" variant="secondary" onClick={() => attempt(async () => { await api("/api/me/sessions", { method: "DELETE" }); toast.success(t("othersEnded")); void sessions.refresh(); })}><LogOut /> {t("endOthers")}</Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {sessions.error ? <ErrorState message={sessions.error.message} onRetry={sessions.refresh} /> : !sessions.data && <Skeleton className="h-16" />}
          {sessions.data?.sessions.map((s) => (
            <div key={s.id} className="flex items-center gap-3 rounded-xl border border-border p-3">
              <Monitor className="size-5 text-fg-muted" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-medium">{ua(s.userAgent)} {s.current && <Badge tone="positive">{t("current")}</Badge>}</p>
                <p className="text-xs text-fg-muted">{t("method", { method: s.method })} · {s.ipAddress ?? "—"} · {t("lastSeen", { time: timeAgo(s.lastSeenAt, locale) })}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => attempt(async () => { const r = await api<{ current: boolean }>(`/api/me/sessions/${s.id}`, { method: "DELETE" }); if (r.current) void refreshAuth(); else void sessions.refresh(); })}>{t("endSession")}</Button>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><div><CardTitle>{t("history")}</CardTitle><CardDescription className="mt-1">{t("alertsBody")}</CardDescription></div></CardHeader>
        <CardContent className="overflow-x-auto">
          {history.error ? <ErrorState message={history.error.message} onRetry={history.refresh} /> : !history.data && <Skeleton className="h-16" />}
          <table className="w-full min-w-[520px] text-sm">
            <tbody>
              {history.data?.events.map((e) => (
                <tr key={e.id} className="border-b border-border last:border-0">
                  <td className="py-2.5">{e.success ? <Badge tone="positive">{t("success")}</Badge> : <Badge tone="negative">{t("failed")}</Badge>} {e.newDevice && <Badge tone="warning"><ShieldAlert />{t("newDevice")}</Badge>}</td>
                  <td className="py-2.5 text-fg-muted">{e.method}{e.reason ? ` · ${e.reason}` : ""}</td>
                  <td className="py-2.5 font-mono text-xs text-fg-muted" dir="ltr">{e.ipAddress ?? "—"}</td>
                  <td className="py-2.5 text-end text-xs text-fg-subtle">{new Date(e.createdAt).toLocaleString(locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

function Segmented<T extends string>({ value, options, onChange, label, testid }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; label: string; testid?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-xl border border-border p-1">
      {options.map((o) => (
        <button key={o.v} role="radio" aria-checked={value === o.v} onClick={() => onChange(o.v)} data-testid={testid ? `${testid}-${o.v}` : undefined}
          className={cn("rounded-lg px-3 py-1.5 text-sm transition-colors", value === o.v ? "bg-surface-3 text-fg" : "text-fg-muted hover:text-fg")}>{o.label}</button>
      ))}
    </div>
  );
}

const ACCENTS = { gold: "#d6b77f", blue: "#6ea8ff", emerald: "#34d399", violet: "#a996f5" } as const;

type StylePreview = { bg: string; card: string; border: string; fg: string; sub: string; bar: string; up: string; radius: number; font: string; blur?: boolean; glow?: string };

/** Mini previews drawn with each style's own colors (dark variant), so the choice is visible before applying it. */
const STYLES: Record<"quantum" | "glass" | "luxury" | "cyber" | "minimal", StylePreview> = {
  quantum: { bg: "radial-gradient(90% 70% at 8% 0%,#0b6d86 0%,transparent 62%),radial-gradient(80% 70% at 100% 100%,#7a1e6c,transparent 62%),#03040a", card: "rgb(10 13 32 / 0.62)", border: "rgb(34 227 255 / 0.45)", fg: "#eef3ff", sub: "#a8b2d6", bar: "linear-gradient(120deg,#22e3ff,#8b5cff 50%,#ff4fd8)", up: "#3dffa8", radius: 12, font: "var(--font-grotesk)", blur: true, glow: "0 0 18px -4px rgb(34 227 255 / 0.55), inset 0 1px 0 rgb(255 255 255 / 0.12)" },
  glass: { bg: "radial-gradient(120% 90% at 0% 0%,#3b4bb8 0%,#05060c 55%),radial-gradient(90% 80% at 100% 100%,#7a2e8f,#05060c 60%)", card: "rgb(255 255 255 / 0.07)", border: "rgb(255 255 255 / 0.18)", fg: "#f2f4fb", sub: "#a3abc2", bar: "linear-gradient(120deg,#7c8cff,#e0e5ff 50%,#a5b1ff)", up: "#34d399", radius: 12, font: "var(--font-grotesk)", blur: true, glow: "inset 0 1px 0 rgb(255 255 255 / 0.2)" },
  luxury: { bg: "#07080a", card: "#0e1014", border: "rgb(255 255 255 / 0.08)", fg: "#eceef2", sub: "#626a78", bar: "linear-gradient(120deg,#9c7b45,#f1dfb6 50%,#d1b07a)", up: "#34d399", radius: 10, font: "var(--font-grotesk)" },
  cyber: { bg: "#04050b", card: "#0a0e1c", border: "rgb(0 240 255 / 0.3)", fg: "#e6fbff", sub: "#5a6f8c", bar: "linear-gradient(120deg,#00f0ff,#7b5cff 50%,#ff2bd6)", up: "#39ff9e", radius: 3, font: "var(--font-mono-jb)" },
  minimal: { bg: "#0a0a0b", card: "#111113", border: "rgb(255 255 255 / 0.09)", fg: "#f4f4f5", sub: "#6b6b74", bar: "#f4f4f5", up: "#34d399", radius: 7, font: "var(--font-inter)" },
};

function StylePicker() {
  const t = useTranslations("settings.appearance");
  const { style, setPref } = usePreferences();
  return (
    <div role="radiogroup" aria-label={t("style")} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {(Object.keys(STYLES) as (keyof typeof STYLES)[]).map((k) => {
        const s = STYLES[k];
        const on = style === k;
        return (
          <button key={k} role="radio" aria-checked={on} onClick={() => setPref("style", k)} data-testid={`style-${k}`}
            className={cn("group rounded-2xl border p-2 text-start transition-all", on ? "border-accent ring-2 ring-accent/30" : "border-border hover:border-border-strong")}>
            <div aria-hidden className="overflow-hidden p-3" style={{ background: s.bg, borderRadius: s.radius + 4 }}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wide" style={{ color: s.fg, fontFamily: s.font }}>OZRAN</span>
                <span className="h-1.5 w-8" style={{ background: s.bar, borderRadius: 99 }} />
              </div>
              <div className="mt-2.5 space-y-1.5 p-2" style={{ background: s.card, border: `1px solid ${s.border}`, borderRadius: s.radius, backdropFilter: s.blur ? "blur(8px)" : undefined, boxShadow: s.glow }}>
                <div className="flex items-center justify-between text-[10px]" style={{ fontFamily: s.font }}><span style={{ color: s.sub }}>SOL</span><span style={{ color: s.up }}>▲ 2.4%</span></div>
                <div className="text-sm font-semibold" style={{ color: s.fg, fontFamily: s.font }}>$184.20</div>
                <div className="h-5 w-full" style={{ background: s.bar, borderRadius: s.radius, opacity: 0.9 }} />
              </div>
            </div>
            <div className="px-1.5 pb-1 pt-2.5">
              <p className="flex items-center gap-2 text-sm font-medium">{t(`styles.${k}.name`)} {on && <span className="size-1.5 rounded-full bg-accent" />}</p>
              <p className="mt-0.5 text-xs text-fg-muted">{t(`styles.${k}.desc`)}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

/** Colour swatches for the neon palettes; "auto" shows the active style's own colours. */
const PALETTE_SWATCH: Record<FxPalette, string> = {
  auto: "linear-gradient(120deg,var(--accent),var(--metal-2),var(--signal))",
  cyber: "linear-gradient(120deg,#22e3ff,#8b5cff,#ff3dd8)",
  aurora: "linear-gradient(120deg,#2bffb1,#3a8bff,#b45cff)",
  sunset: "linear-gradient(120deg,#ff9a3d,#ff3d7f,#ffd23f)",
  ice: "linear-gradient(120deg,#8fd8ff,#4f7bff,#e8f4ff)",
};

/** What the neon field reports on <html data-fx-state> (components/fx/neon-field.tsx), and the OS motion flag. */
function useFxEnvironment() {
  const [fxState, setFxState] = useState<string | undefined>(undefined);
  const [osReduced, setOsReduced] = useState(false);
  useEffect(() => {
    const el = document.documentElement;
    const read = () => setFxState(el.dataset.fxState);
    read();
    const o = new MutationObserver(read);
    o.observe(el, { attributes: true, attributeFilter: ["data-fx-state"] });
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMq = () => setOsReduced(mq.matches);
    onMq();
    mq.addEventListener("change", onMq);
    return () => { o.disconnect(); mq.removeEventListener("change", onMq); };
  }, []);
  return { fxState, osReduced };
}

function PercentSlider({ value, onChange, label, testid, disabled }: { value: number; onChange: (v: number) => void; label: string; testid: string; disabled?: boolean }) {
  const locale = useLocale();
  return (
    <div className="flex items-center gap-3">
      <input type="range" min={0} max={100} step={5} value={value} disabled={disabled} aria-label={label} data-testid={testid}
        onChange={(e) => onChange(Number(e.target.value))} className="h-2 w-44 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50" />
      <output className="w-9 text-end text-sm tabular text-fg-muted">{new Intl.NumberFormat(locale).format(value)}</output>
    </div>
  );
}

function EffectsCard() {
  const t = useTranslations("settings.appearance.effects");
  const p = usePreferences();
  const { fxState, osReduced } = useFxEnvironment();
  const off = !p.fx || p.style === "minimal";
  const reset = () => {
    for (const [k, v] of Object.entries(DEFAULT_FX) as [keyof typeof DEFAULT_FX, never][]) p.setPref(k, v);
    toast.success(t("resetDone"));
  };
  const note =
    p.style === "minimal" ? t("minimal")
    : !p.fx ? null
    : fxState === "software" ? t("software")
    : fxState === "unsupported" || fxState === "lost" ? t("unsupported")
    : p.motion === "off" ? t("motionOff")
    : osReduced && !p.fxForceMotion ? t("deviceReduced")
    : null;
  return (
    <Card data-testid="fx-card">
      <CardHeader>
        <div className="flex items-start gap-3">
          <span aria-hidden className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-metal text-[var(--metal-fg)] shadow-[0_6px_20px_-8px_var(--metal-glow)]"><Sparkles className="size-4" /></span>
          <div><CardTitle>{t("title")}</CardTitle><CardDescription className="mt-1">{t("hint")}</CardDescription></div>
        </div>
      </CardHeader>
      <CardContent>
        {note && <Notice tone="neutral" icon={<Info />} className="mb-2" ><span data-testid="fx-note">{note}</span></Notice>}
        <Row title={t("background")} hint={t("backgroundHint")}>
          <Switch checked={p.fx} disabled={p.style === "minimal"} onCheckedChange={(v) => p.setPref("fx", v)} aria-label={t("background")} data-testid="fx-toggle" />
        </Row>
        <Row title={t("scene")}>
          <Segmented label={t("scene")} value={p.fxScene} onChange={(v) => p.setPref("fxScene", v)} testid="fx-scene"
            options={FX_SCENES.map((v) => ({ v, label: t(`scenes.${v}`) }))} />
        </Row>
        <Row title={t("intensity")}>
          <PercentSlider label={t("intensity")} value={p.fxIntensity} onChange={(v) => p.setPref("fxIntensity", v)} testid="fx-intensity" disabled={off} />
        </Row>
        <Row title={t("speed")} hint={t("speedHint")}>
          <PercentSlider label={t("speed")} value={p.fxSpeed} onChange={(v) => p.setPref("fxSpeed", v)} testid="fx-speed" disabled={off} />
        </Row>
        <Row title={t("palette")}>
          <div role="radiogroup" aria-label={t("palette")} className="flex flex-wrap gap-2">
            {FX_PALETTES.map((k) => (
              <button key={k} role="radio" aria-checked={p.fxPalette === k} onClick={() => p.setPref("fxPalette", k)} data-testid={`fx-palette-${k}`} disabled={off}
                className={cn("flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition-colors disabled:opacity-50", p.fxPalette === k ? "border-accent bg-accent/10 text-fg" : "border-border text-fg-muted hover:border-border-strong hover:text-fg")}>
                <span aria-hidden className="size-4 rounded-full ring-1 ring-black/10" style={{ background: PALETTE_SWATCH[k] }} />{t(`palettes.${k}`)}
              </button>
            ))}
          </div>
        </Row>
        <Row title={t("pointer")} hint={t("pointerHint")}>
          <Switch checked={p.fxPointer} disabled={off} onCheckedChange={(v) => p.setPref("fxPointer", v)} aria-label={t("pointer")} data-testid="fx-pointer" />
        </Row>
        <Row title={t("tilt")} hint={t("tiltHint")}>
          <Switch checked={p.tilt3d} onCheckedChange={(v) => p.setPref("tilt3d", v)} aria-label={t("tilt")} data-testid="fx-tilt" />
        </Row>
        {/* Only on a device that asks for reduced motion: there the device setting wins unless this is turned on. It covers
            every animation on the site, not only the background, so it stays usable with the background off. */}
        {osReduced && (
          <Row title={t("forceMotion")} hint={t("forceMotionHint")}>
            <Switch checked={p.fxForceMotion} disabled={p.motion === "off"} onCheckedChange={(v) => p.setPref("fxForceMotion", v)} aria-label={t("forceMotion")} data-testid="fx-force-motion" />
          </Row>
        )}
        <Row title={t("quality")} hint={t("qualityHint")}>
          <Segmented label={t("quality")} value={p.fxQuality} onChange={(v) => p.setPref("fxQuality", v)} testid="fx-quality"
            options={FX_QUALITIES.map((v) => ({ v, label: t(`qualities.${v}`) }))} />
        </Row>
        <div className="pt-4">
          <Button variant="secondary" size="sm" onClick={reset} data-testid="fx-reset"><RotateCcw /> {t("reset")}</Button>
        </div>
      </CardContent>
    </Card>
  );
}

function AppearanceTab({ save }: { save: (p: Settings) => void }) {
  const t = useTranslations("settings.appearance");
  const tn = useTranslations("nav");
  const { theme, setTheme } = useTheme();
  const { motion, density, fontScale, accent, toastPosition, setPref } = usePreferences();
  const mounted = useMounted();
  return (
    <div className="space-y-4">
    <Card>
      <CardHeader><div><CardTitle>{t("style")}</CardTitle><CardDescription className="mt-1">{t("styleHint")}</CardDescription></div></CardHeader>
      <CardContent><StylePicker /></CardContent>
    </Card>
    <EffectsCard />
    <MarketsCard />
    <Card>
      <CardContent>
        <Row title={t("theme")}>
          <div className="flex gap-1 rounded-xl border border-border p-1">
            {(["dark", "light", "system"] as const).map((v) => (
              <button key={v} aria-pressed={mounted && theme === v} onClick={() => { setTheme(v); save({ theme: v }); }} className={cn("rounded-lg px-3 py-1.5 text-sm", mounted && theme === v ? "bg-surface-3 text-fg" : "text-fg-muted")} data-testid={`theme-${v}`}>
                {tn(v === "dark" ? "themeDark" : v === "light" ? "themeLight" : "themeSystem")}
              </button>
            ))}
          </div>
        </Row>
        <Row title={t("accent")} hint={t("accentHint")}>
          <div role="radiogroup" aria-label={t("accent")} className="flex gap-2">
            <button role="radio" aria-checked={accent === "auto"} aria-label={t("accents.auto")} title={t("accents.auto")} onClick={() => setPref("accent", "auto")} data-testid="accent-auto"
              className={cn("grid size-8 place-items-center rounded-full border-2 bg-surface-2 text-[10px] font-semibold text-fg-muted transition-transform hover:scale-110", accent === "auto" ? "border-fg scale-110" : "border-border")}>A</button>
            {(Object.keys(ACCENTS) as (keyof typeof ACCENTS)[]).map((k) => (
              <button key={k} role="radio" aria-checked={accent === k} aria-label={t(`accents.${k}`)} title={t(`accents.${k}`)} onClick={() => setPref("accent", k)} data-testid={`accent-${k}`}
                className={cn("size-8 rounded-full border-2 transition-transform hover:scale-110", accent === k ? "border-fg scale-110" : "border-transparent")} style={{ background: ACCENTS[k] }} />
            ))}
          </div>
        </Row>
        <Row title={t("fontSize")}>
          <Segmented label={t("fontSize")} value={fontScale} onChange={(v) => setPref("fontScale", v)} testid="font"
            options={[{ v: "sm", label: t("small") }, { v: "md", label: t("medium") }, { v: "lg", label: t("large") }]} />
        </Row>
        <Row title={t("density")}>
          <Select aria-label={t("density")} value={density} onChange={(e) => { const v = e.target.value as "comfortable" | "compact"; setPref("density", v); save({ density: v }); }} className="w-44">
            <option value="comfortable">{t("comfortable")}</option><option value="compact">{t("compact")}</option>
          </Select>
        </Row>
        <Row title={t("animations")} hint={t("animationsHint")}>
          <Segmented label={t("animations")} value={motion} onChange={(v) => { setPref("motion", v); save({ reduceMotion: v === "off" }); }} testid="motion"
            options={[{ v: "full", label: t("animFull") }, { v: "subtle", label: t("animSubtle") }, { v: "off", label: t("animOff") }]} />
        </Row>
        <Row title={t("toastPosition")}>
          <Segmented label={t("toastPosition")} value={toastPosition} onChange={(v) => setPref("toastPosition", v)}
            options={[{ v: "top", label: t("top") }, { v: "bottom", label: t("bottom") }]} />
        </Row>
      </CardContent>
    </Card>
    </div>
  );
}

/** Kept on this device, so they also work without an account. */
function MarketsCard() {
  const t = useTranslations("settings.markets");
  const tc = useTranslations("market.chart");
  const locale = useLocale();
  const { chartTimeframe, chartMode, currency, setPref } = usePreferences();
  const names = new Intl.DisplayNames([locale], { type: "currency" });
  return (
    <Card>
      <CardHeader><CardTitle>{t("title")}</CardTitle></CardHeader>
      <CardContent>
        <Row title={t("currency")} hint={t("currencyHint")}>
          <Select value={currency} onChange={(e) => setPref("currency", e.target.value as Currency)} className="w-56" aria-label={t("currency")} data-testid="pref-currency">
            {CURRENCIES.map((c) => <option key={c} value={c}>{`${c} · ${names.of(c)}`}</option>)}
          </Select>
        </Row>
        <Row title={t("timeframe")} hint={t("timeframeHint")}><Segmented label={t("timeframe")} value={chartTimeframe} onChange={(v) => setPref("chartTimeframe", v)} options={DEFAULT_TIMEFRAMES.map((v) => ({ v, label: v }))} testid="pref-tf" /></Row>
        <Row title={t("chartMode")}><Segmented label={t("chartMode")} value={chartMode} onChange={(v) => setPref("chartMode", v)} options={CHART_MODES.map((v) => ({ v, label: tc(v) }))} testid="pref-chart" /></Row>
      </CardContent>
    </Card>
  );
}

function PrivacyTab() {
  const t = useTranslations("settings.privacy");
  const { hideBalances, refreshRate, haptics, setPref, resetPrefs } = usePreferences();
  const [canVibrate, setCanVibrate] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- feature detection after mount
  useEffect(() => setCanVibrate(typeof navigator !== "undefined" && "vibrate" in navigator), []);
  return (
    <div className="space-y-4">
      <Card>
        <CardContent>
          <Row title={t("hideBalances")} hint={t("hideBalancesHint")}>
            <Switch checked={hideBalances} onCheckedChange={(v) => setPref("hideBalances", v)} aria-label={t("hideBalances")} data-testid="hide-balances" />
          </Row>
          <Row title={t("refresh")} hint={t("refreshHint")}>
            <Select value={refreshRate} onChange={(e) => setPref("refreshRate", e.target.value as typeof refreshRate)} className="w-44" aria-label={t("refresh")}>
              {(["fast", "normal", "saver", "paused"] as const).map((v) => <option key={v} value={v}>{t(`rate.${v}`)}</option>)}
            </Select>
          </Row>
          <Row title={t("haptics")} hint={canVibrate ? t("hapticsHint") : t("hapticsUnsupported")}>
            <Switch checked={haptics && canVibrate} disabled={!canVibrate} onCheckedChange={(v) => setPref("haptics", v)} aria-label={t("haptics")} />
          </Row>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><div><CardTitle>{t("localData")}</CardTitle><CardDescription className="mt-1">{t("localDataHint")}</CardDescription></div></CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => { resetPrefs(); toast.success(t("resetDone")); }}>{t("resetPrefs")}</Button>
          <Button variant="secondary" onClick={async () => {
            try {
              if ("caches" in window) for (const k of await caches.keys()) await caches.delete(k);
              toast.success(t("cacheCleared"));
            } catch (e) { toast.error((e as Error).message); }
          }}>{t("clearCache")}</Button>
        </CardContent>
      </Card>
    </div>
  );
}

function LanguageTab({ save }: { save: (p: Settings) => void }) {
  const t = useTranslations("settings.language");
  const locale = useLocale();
  const change = useChangeLocale();
  return (
    <Card>
      <CardHeader><div><CardTitle>{t("title")}</CardTitle><CardDescription className="mt-1">{t("hint")}</CardDescription></div></CardHeader>
      <CardContent className="grid gap-2 sm:grid-cols-2">
        {locales.map((l) => (
          <button key={l} lang={l} aria-pressed={l === locale} onClick={() => { save({ locale: l }); change(l); }} className={cn("flex items-center justify-between rounded-xl border px-4 py-3 text-start", l === locale ? "border-accent bg-accent/5" : "border-border hover:bg-surface-2")} data-testid={`lang-${l}`}>
            <span className="font-medium">{LANGUAGE_NAMES[l]}</span>{l === locale && <span className="size-2 rounded-full bg-accent" />}
          </button>
        ))}
      </CardContent>
    </Card>
  );
}

function NotificationsTab({ settings, save }: { settings: Settings | null; save: (p: Settings) => void }) {
  const t = useTranslations("settings.notifications");
  if (!settings) return <Skeleton className="h-64" />;
  const rows: [string, string][] = [["notifyPriceAlerts", "priceAlerts"], ["notifyWalletActivity", "walletActivity"], ["notifyProjectUpdates", "projectUpdates"], ["notifyLaunchpad", "launchpad"], ["notifyTxStatus", "txStatus"], ["notifySecurity", "security"]];
  return (
    <Card>
      <CardContent>
        <PushSetting />
        {rows.map(([k, label]) => (
          <Row key={k} title={t(label)} hint={k === "notifyPriceAlerts" ? t("priceAlertsHint") : k === "notifyLaunchpad" ? t("launchpadHint") : undefined}>
            <Switch checked={!!settings[k]} onCheckedChange={(v) => save({ [k]: v })} aria-label={t(label)} />
          </Row>
        ))}
        <Row title={t("email")} hint={t("emailHint")}><Switch checked={!!settings.emailNotifications} onCheckedChange={(v) => save({ emailNotifications: v })} aria-label={t("email")} /></Row>
      </CardContent>
    </Card>
  );
}

function TradingTab({ settings, save }: { settings: Settings | null; save: (p: Settings) => void }) {
  const t = useTranslations("settings.trading");
  const [customSlip, setCustomSlip] = useState("");
  const [customFee, setCustomFee] = useState("");
  if (!settings) return <Skeleton className="h-64" />;
  const bps = Number(settings.defaultSlippageBps);
  const fee = String(settings.priorityFee);
  const isCustomFee = fee.startsWith("custom:");
  const slipOk = /^\d{1,2}(\.\d{1,2})?$/.test(customSlip) && Number(customSlip) > 0 && Number(customSlip) <= 50;
  const feeOk = /^\d{1,8}$/.test(customFee) && Number(customFee) > 0 && Number(customFee) <= 10_000_000;
  return (
    <Card>
      <CardContent>
        <Row title={t("slippage")} hint={t("slippageHint")}>
          <div className="flex flex-wrap items-center justify-end gap-1">
            {[10, 50, 100, 300].map((v) => (
              <button key={v} aria-pressed={bps === v} onClick={() => save({ defaultSlippageBps: v })} className={cn("rounded-lg border px-2.5 py-1.5 text-xs tabular", bps === v ? "border-accent text-accent" : "border-border text-fg-muted")}>{v / 100}%</button>
            ))}
            <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); if (slipOk) { save({ defaultSlippageBps: Math.round(Number(customSlip) * 100) }); setCustomSlip(""); } }}>
              <Input value={customSlip} onChange={(e) => setCustomSlip(e.target.value.replace(",", "."))} inputMode="decimal" placeholder={![10, 50, 100, 300].includes(bps) ? `${bps / 100}%` : t("custom")} aria-label={t("customSlippage")} className="h-8 w-20 text-xs" dir="ltr" />
              <Button size="sm" variant="ghost" type="submit" disabled={!slipOk}>{t("set")}</Button>
            </form>
          </div>
        </Row>
        {bps > 500 && <Notice tone="warning">{t("highSlippage")}</Notice>}
        <Row title={t("priority")} hint={t("priorityHint")}>
          <div className="flex flex-wrap items-center justify-end gap-1">
            <Select aria-label={t("priority")} value={isCustomFee ? "custom" : fee} onChange={(e) => { if (e.target.value !== "custom") { setCustomFee(""); save({ priorityFee: e.target.value }); } else setCustomFee(isCustomFee ? fee.slice(7) : "10000"); }} className="w-36">
              {["auto", "low", "medium", "high"].map((v) => <option key={v} value={v}>{t(v)}</option>)}
              <option value="custom">{t("custom")}</option>
            </Select>
            {(isCustomFee || customFee) && (
              <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); if (feeOk) { save({ priorityFee: `custom:${customFee}` }); setCustomFee(""); } }}>
                <Input value={customFee} onChange={(e) => setCustomFee(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder={isCustomFee ? fee.slice(7) : "10000"} aria-label={t("lamports")} className="h-8 w-28 text-xs" dir="ltr" />
                <Button size="sm" variant="ghost" type="submit" disabled={!feeOk}>{t("set")}</Button>
              </form>
            )}
          </div>
        </Row>
        <Row title={t("confirm")} hint={t("confirmHint")}><Switch checked={!!settings.confirmTransactions} onCheckedChange={(v) => save({ confirmTransactions: v })} aria-label={t("confirm")} /></Row>
      </CardContent>
    </Card>
  );
}

const GROUPS = [
  { key: "you", items: [["account", UserRound], ["wallet", Wallet], ["security", ShieldCheck], ["privacy", Lock]] },
  { key: "app", items: [["appearance", Palette], ["language", Languages], ["notifications", Bell], ["trading", ArrowLeftRight]] },
] as const;
const TABS: string[] = GROUPS.flatMap((g) => g.items.map(([k]) => k));
const PUBLIC_TABS = new Set(["appearance", "privacy", "language"]);

const LINK_ERRORS = ["google_not_configured", "google_in_use", "oauth_state", "oauth_failed", "email_unverified"] as const;

export function SettingsCenter() {
  const t = useTranslations("settings");
  const params = useSearchParams();
  const asked = params.get("tab") ?? "";
  // The address holds the open section, so links from the menus work on this page too and Back returns to the last one.
  const tab = TABS.includes(asked) ? asked : "account";
  const setTab = (v: string) => {
    // A click reports the new section twice (press, then focus) before the address change is rendered: add one step to the history, not two.
    if (new URLSearchParams(window.location.search).get("tab") !== v) window.history.pushState(null, "", `?tab=${v}`);
  };
  const { settings, error, refresh, save, signedIn } = useServerSettings();
  const unread = error && <ErrorState message={error.message} onRetry={refresh} />;
  const { loading } = useAuth();

  // The answer of "Link Google", which leaves the site and comes back here (BUG-112).
  const ta = useTranslations("auth.errors");
  const tn = useTranslations("notifications");
  const linkError = params.get("error"), linked = params.get("linked");
  useEffect(() => {
    if (!linkError && !linked) return;
    if (linkError) toast.error(ta((LINK_ERRORS as readonly string[]).includes(linkError) ? (linkError as (typeof LINK_ERRORS)[number]) : "generic"), { id: "google-link", duration: 12_000 });
    else if (linked === "google") toast.success(tn("googleLinked.title"), { id: "google-link" });
    window.history.replaceState(null, "", "?tab=account");
  }, [linkError, linked, ta, tn]);

  const needsAuth = !PUBLIC_TABS.has(tab) && !signedIn && !loading;

  return (
    <SideTabs value={tab} onChange={setTab} label={t("sections")} groups={GROUPS.map((g) => ({ label: t(`groups.${g.key}`), items: g.items.map(([key, icon]) => ({ key, icon, label: t(`tabs.${key}`) })) }))}>
      {!signedIn && !loading && !needsAuth && <Notice tone="signal" className="mb-5">{t("signInHint")}</Notice>}
      {needsAuth ? <RequireAuth>{null}</RequireAuth> : (
        <>
          <TabsContent value="account"><AccountTab /></TabsContent>
          <TabsContent value="wallet"><WalletTab save={save} /></TabsContent>
          <TabsContent value="security">{signedIn && <SecurityTab />}</TabsContent>
          <TabsContent value="appearance"><AppearanceTab save={save} /></TabsContent>
          <TabsContent value="privacy"><PrivacyTab /></TabsContent>
          <TabsContent value="language"><LanguageTab save={save} /></TabsContent>
          <TabsContent value="notifications">{unread || <NotificationsTab settings={settings} save={save} />}</TabsContent>
          <TabsContent value="trading">{unread || <TradingTab settings={settings} save={save} />}</TabsContent>
        </>
      )}
    </SideTabs>
  );
}
