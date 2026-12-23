"use client";
import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { WifiOff } from "lucide-react";

const subscribe = (cb: () => void) => { window.addEventListener("online", cb); window.addEventListener("offline", cb); return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); }; };

/** Says why nothing updates while the device has no connection. Above the phone tab bar; leaves on its own. */
export function OfflineNotice() {
  const t = useTranslations("pwa");
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[90] flex justify-center lg:bottom-6">
      {!online && <p className="flex max-w-lg items-center gap-2.5 rounded-xl border border-warning/40 bg-bg-elevated px-4 py-3 text-sm text-fg shadow-lg" data-testid="offline-notice"><WifiOff className="size-4 shrink-0 text-warning" aria-hidden /> {t("offline")}</p>}
    </div>
  );
}
