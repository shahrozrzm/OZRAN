"use client";
/**
 * Installable-app support:
 *  - registers /sw.js in production (it never caches API or financial data; see public/sw.js)
 *  - captures Chrome/Android's install prompt so we can offer our own "Install app" button
 *  - on iPhone/iPad (no install prompt exists there) shows the Share → Add to Home Screen steps
 * Nothing is installed without the user tapping the button and confirming the browser's own dialog.
 */
import { useEffect, useSyncExternalStore, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { rememberLocale } from "@/i18n/remember-locale";
import { Download, Share, SquarePlus, Check } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

// Listen as early as possible: Chrome fires the event once, often before React mounts.
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as InstallPromptEvent; emit(); });
  window.addEventListener("appinstalled", () => { deferred = null; installed = true; emit(); });
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || window.matchMedia("(display-mode: minimal-ui)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
function isIos() {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
}

type InstallState = "unavailable" | "prompt" | "ios" | "installed";
function snapshot(): InstallState {
  if (installed || isStandalone()) return "installed";
  if (deferred) return "prompt";
  if (isIos()) return "ios";
  return "unavailable";
}
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

export function useInstallState() {
  return useSyncExternalStore(subscribe, snapshot, () => "unavailable" as InstallState);
}

/** Registers the service worker once, in production builds only (dev assets change on every edit). */
export function ServiceWorkerRegistrar() {
  // The server does this for a plain page load, but not for one that comes through the service worker (BUG-156).
  const locale = useLocale();
  useEffect(() => rememberLocale(locale), [locale]);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") {
      // A worker left over from a production build on localhost would serve stale dev assets.
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
      return;
    }
    const register = () => navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);
  return null;
}

/** "Install app" button. Renders nothing when the app is already installed or the browser can't install it. */
export function InstallAppButton({ className, compact }: { className?: string; compact?: boolean }) {
  const t = useTranslations("pwa");
  const state = useInstallState();
  const [iosOpen, setIosOpen] = useState(false);
  if (state === "unavailable" || state === "installed") return null;

  const onClick = async () => {
    if (state === "ios") return setIosOpen(true);
    const ev = deferred;
    if (!ev) return;
    // A browser may refuse to show its question again: the button then goes away instead of doing nothing.
    const { outcome } = await ev.prompt().then(() => ev.userChoice).catch(() => ({ outcome: "dismissed" as const }));
    deferred = null; // a prompt event can be used once
    if (outcome === "accepted") installed = true;
    emit();
  };

  return (
    <>
      <button
        type="button"
        onClick={onClick}
        data-testid="install-app"
        className={cn(
          "inline-flex items-center gap-2 rounded-lg border border-border text-sm text-fg-muted transition-colors hover:border-border-strong hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          compact ? "size-8 justify-center" : "h-9 px-3",
          className,
        )}
        aria-label={t("install")}
        title={t("install")}
      >
        <Download className="size-4 shrink-0" />
        {!compact && <span className="truncate">{t("install")}</span>}
      </button>
      <Dialog open={iosOpen} onOpenChange={setIosOpen}>
        <DialogContent title={t("iosTitle")} description={t("iosIntro")} data-testid="install-ios-steps">
          <ol className="space-y-3 text-sm">
            <li className="flex items-start gap-3"><Step n={1} /><span className="pt-0.5">{t.rich("iosStep1", { icon: () => <Share className="mx-0.5 inline size-4 align-[-3px] text-accent" aria-label="Share" /> })}</span></li>
            <li className="flex items-start gap-3"><Step n={2} /><span className="pt-0.5">{t.rich("iosStep2", { icon: () => <SquarePlus className="mx-0.5 inline size-4 align-[-3px] text-accent" aria-hidden /> })}</span></li>
            <li className="flex items-start gap-3"><Step n={3} /><span className="pt-0.5">{t("iosStep3")}</span></li>
          </ol>
          <p className="mt-4 text-xs text-fg-subtle">{t("iosSafari")}</p>
          <Button className="mt-5 w-full" onClick={() => setIosOpen(false)}><Check /> {t("gotIt")}</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Step({ n }: { n: number }) {
  return <span className="grid size-6 shrink-0 place-items-center rounded-full border border-border-strong text-xs font-semibold tabular">{n}</span>;
}
