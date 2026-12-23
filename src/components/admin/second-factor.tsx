"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { KeyRound, ShieldAlert, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CopyButton, ErrorState, Notice, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/client/use-fetch";
import { api } from "@/lib/client/api";

export type SecondFactorState = { enabled: boolean; verified: boolean; recoveryLeft: number };
const PATH = "/api/admin/second-factor";

function CodeForm({ label, button, danger, recovery, onCode }: { label: string; button: string; danger?: boolean; /** Recovery codes (letters) are accepted here too. */ recovery?: boolean; onCode: (code: string) => Promise<void> }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = /^\d{6}$/.test(code.trim()) || (!!recovery && /^[A-Za-z0-9]{5}-?[A-Za-z0-9]{5}$/.test(code.trim()));
  return (
    <form className="grid max-w-sm gap-2" onSubmit={async (e) => {
      e.preventDefault();
      if (!ready || busy) return;
      setBusy(true); setError(null);
      try { await onCode(code.trim()); } catch (x) { setError((x as Error).message); setCode(""); } finally { setBusy(false); }
    }}>
      <label className="grid gap-1.5 text-sm">{label}
        <Input value={code} onChange={(e) => setCode(e.target.value)} inputMode={recovery ? "text" : "numeric"} autoComplete="one-time-code" maxLength={11} dir="ltr" aria-invalid={!!error} className="font-mono tracking-widest" data-testid="second-factor-code" /></label>
      {error && <p role="alert" className="text-sm text-negative">{error}</p>}
      <Button type="submit" variant={danger ? "danger" : "primary"} loading={busy} disabled={!ready} className="justify-self-start" data-testid="second-factor-submit">{button}</Button>
    </form>
  );
}

/** Shown in place of the whole admin area until the code is given. The server refuses every admin request until then. */
export function SecondFactorGate({ onPassed }: { onPassed: () => void }) {
  const t = useTranslations("admin.security");
  return (
    <Card data-testid="second-factor-gate"><CardContent className="grid gap-4 p-6">
      <KeyRound className="size-8 text-accent" aria-hidden />
      <div><h2 className="font-display text-xl font-semibold">{t("gateTitle")}</h2><p className="mt-1 max-w-xl text-sm text-fg-muted">{t("gateBody")}</p></div>
      <CodeForm label={t("codeOrRecovery")} button={t("continue")} recovery onCode={async (code) => { await api(PATH, { method: "PATCH", json: { code } }); onPassed(); }} />
    </CardContent></Card>
  );
}

export function AdminSecurity() {
  const t = useTranslations("admin.security");
  const { data, error, refresh } = useApi<SecondFactorState>(PATH);
  const [setup, setSetup] = useState<{ secret: string; url: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [turningOff, setTurningOff] = useState(false);
  const [busy, setBusy] = useState(false);
  if (error && !data) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-64" />;

  async function begin() {
    setBusy(true);
    try { setSetup(await api(PATH, { method: "POST" })); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Card data-testid="admin-security">
      <CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="size-4" /> {t("title")}</CardTitle>
        <Badge tone={data.enabled ? "positive" : "warning"} data-testid="second-factor-state">{data.enabled ? <ShieldCheck /> : <ShieldAlert />} {data.enabled ? t("on") : t("off")}</Badge></CardHeader>
      <CardContent className="grid grid-cols-1 gap-5">
        <p className="max-w-2xl text-sm leading-relaxed text-fg-muted">{t("body")}</p>
        {codes ? (
          <div className="grid gap-3" data-testid="recovery-codes">
            <Notice tone="warning" title={t("recoveryTitle")}>{t("recoveryBody")}</Notice>
            <ul className="grid max-w-sm grid-cols-2 gap-2 rounded-xl border border-border p-4 font-mono text-sm" dir="ltr">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
            <div className="flex flex-wrap items-center gap-3"><Button onClick={() => { setCodes(null); void refresh(); }} data-testid="recovery-done">{t("recoveryDone")}</Button><CopyButton value={codes.join("\n")} /></div>
          </div>
        ) : data.enabled ? (
          <>
            <p className="text-sm text-fg-muted">{t("recoveryLeft", { n: data.recoveryLeft })}</p>
            {data.recoveryLeft < 3 && <Notice tone="warning">{t("recoveryLow")}</Notice>}
            {!turningOff ? <Button variant="secondary" className="justify-self-start" onClick={() => setTurningOff(true)} data-testid="second-factor-off">{t("turnOff")}</Button>
              : <CodeForm danger recovery label={t("codeOrRecovery")} button={t("turnOff")} onCode={async (code) => { await api(PATH, { method: "PATCH", json: { code, off: true } }); setTurningOff(false); setSetup(null); toast.success(t("turnedOff")); await refresh(); }} />}
          </>
        ) : !setup ? <Button className="justify-self-start" loading={busy} onClick={begin} data-testid="second-factor-begin">{t("turnOn")}</Button> : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
            <Qr text={setup.url} label={t("scan")} />
            <div className="grid content-start gap-4">
              <ol className="grid list-decimal gap-2 ps-5 text-sm text-fg-muted"><li>{t("step1")}</li><li>{t("step2")}</li><li>{t("step3")}</li></ol>
              <div className="text-sm"><p className="text-fg-muted">{t("manual")}</p>
                <p className="mt-1 flex items-center gap-2"><code className="min-w-0 rounded-lg bg-surface-2 px-2 py-1 font-mono text-xs [overflow-wrap:anywhere]" dir="ltr" data-testid="second-factor-secret">{setup.secret}</code><CopyButton value={setup.secret} /></p></div>
              <CodeForm label={t("code")} button={t("confirm")} onCode={async (code) => { const r = await api<{ recoveryCodes: string[] }>(PATH, { method: "PUT", json: { code } }); setSetup(null); setCodes(r.recoveryCodes); }} />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Drawn in the browser; the secret is never sent to an image service. Always dark on white, so a phone can read it. */
function Qr({ text, label }: { text: string; label: string }) {
  const [cells, setCells] = useState<{ size: number; path: string } | null>(null);
  useEffect(() => {
    let live = true;
    void import("qrcode").then(({ create }) => {
      const { modules: m } = create(text, { errorCorrectionLevel: "M" });
      let path = "";
      for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(y, x)) path += `M${x} ${y}h1v1h-1z`;
      if (live) setCells({ size: m.size, path });
    }).catch(() => {});
    return () => { live = false; };
  }, [text]);
  if (!cells) return <Skeleton className="size-48" />;
  return <svg role="img" aria-label={label} viewBox={`-3 -3 ${cells.size + 6} ${cells.size + 6}`} className="size-48 rounded-xl bg-white" shapeRendering="crispEdges"><path d={cells.path} fill="#000" /></svg>;
}
