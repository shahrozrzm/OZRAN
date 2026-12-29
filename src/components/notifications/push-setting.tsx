"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { BellRing, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/misc";
import { api } from "@/lib/client/api";
import { b64url } from "@/lib/push/vapid";

type State = "loading" | "unsupported" | "notConfigured" | "needsInstall" | "denied" | "off" | "on";

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Push notifications on this device. The browser's push service only learns "something happened", never what. */
export function PushSetting() {
  const t = useTranslations("settings.notifications.push");
  const [state, setState] = useState<State>("loading");
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      if (!supported()) return live && setState(isIos() && !standalone() ? "needsInstall" : "unsupported");
      // A lost request is not "not set up": the switch stays usable and asks again.
      const r = await api<{ publicKey: string | null }>("/api/push/key").catch(() => null);
      if (!live) return;
      if (r && !r.publicKey) return setState("notConfigured");
      setKey(r?.publicKey ?? null);
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (live) setState(sub ? "on" : "off");
    })().catch(() => live && setState("unsupported"));
    return () => { live = false; };
  }, []);

  async function enable() {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "denied" : "off"); return; }
      const serverKey = key ?? (await api<{ publicKey: string | null }>("/api/push/key")).publicKey;
      if (!serverKey) return setState("notConfigured");
      const reg = (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64url.decode(serverKey) });
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      await api("/api/push/subscriptions", { method: "POST", json: { endpoint: j.endpoint, keys: j.keys } });
      setState("on");
      toast.success(t("enabled"));
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await api("/api/push/subscriptions", { method: "DELETE", json: { endpoint: sub.endpoint } }).catch(() => {});
        await sub.unsubscribe();
      }
      setState("off");
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setBusy(false); }
  }

  async function test() {
    setBusy(true);
    try { await api("/api/push/test", { method: "POST" }); toast.success(t("testSent")); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  const hint = state === "on" || state === "off" || state === "loading" ? t("hint") : t(state);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border py-4" data-testid="push-setting" data-state={state}>
      <div className="min-w-[min(14rem,100%)] flex-1">
        <p className="flex items-center gap-1.5 text-sm font-medium"><BellRing className="size-4 text-accent" />{t("title")}</p>
        <p className="mt-0.5 text-xs text-fg-muted">{hint}</p>
      </div>
      <div className="flex items-center gap-2">
        {state === "on" && <Button size="sm" variant="ghost" onClick={test} disabled={busy}><Send /> {t("test")}</Button>}
        <Switch checked={state === "on"} disabled={busy || (state !== "on" && state !== "off")} onCheckedChange={(v) => (v ? enable() : disable())} aria-label={t("title")} />
      </div>
    </div>
  );
}
