"use client";
import dynamic from "next/dynamic";
import { noDecoration } from "@/lib/client/no-decoration";
import { useTranslations } from "next-intl";
import { ThemeProvider } from "next-themes";
import { Direction } from "radix-ui";
import { Toaster } from "sonner";
import { NetworkProvider } from "./network-provider";
import { PreferencesProvider, usePrefsOptional } from "./preferences-provider";
import { ServiceWorkerRegistrar } from "@/components/pwa/pwa";
import { ErrorReporter } from "./error-reporter";
import { Fx } from "./fx";
import { OfflineNotice } from "@/components/shell/offline-notice";
import { ApiErrorLocalizer } from "./api-error-localizer";

// The neon background loads after the page, in its own chunk, and only in the browser (it is a WebGL canvas).
const NeonField = dynamic(() => import("@/components/fx/neon-field").then((m) => m.default).catch(noDecoration), { ssr: false });

/** Everything every page needs. Wallet and account are in `AccountArea`, only where they are used. */
export function Providers({ children, dir }: { children: React.ReactNode; dir: "ltr" | "rtl" }) {
  // Radix parts (tabs, menus) write their own dir attribute and default to left-to-right unless told otherwise.
  return (
    <Direction.Provider dir={dir}>
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange={false} storageKey="ozran.theme">
      <ApiErrorLocalizer />
      <OfflineNotice />
      <PreferencesProvider>
        <NetworkProvider>
          {children}
          <ServiceWorkerRegistrar />
          <ErrorReporter />
          <Fx />
          <NeonField />
          <PrefToaster dir={dir} />
        </NetworkProvider>
      </PreferencesProvider>
    </ThemeProvider>
    </Direction.Provider>
  );
}

function PrefToaster({ dir }: { dir: "ltr" | "rtl" }) {
  const { toastPosition } = usePrefsOptional();
  const t = useTranslations("ui");
  const side = dir === "rtl" ? "left" : "right";
  // On phones a top toast is easier to see above the bottom navigation.
  return <Toaster position={`${toastPosition}-${side}`} theme="system" richColors closeButton dir={dir} containerAriaLabel={t("notices")} toastOptions={{ closeButtonAriaLabel: t("close") }} />;
}
