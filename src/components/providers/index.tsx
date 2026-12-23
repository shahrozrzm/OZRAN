"use client";
import dynamic from "next/dynamic";
import { ThemeProvider } from "next-themes";
import { Direction } from "radix-ui";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NetworkProvider } from "./network-provider";
import { SolanaWalletProvider } from "./wallet-provider";
import { AuthProvider } from "./auth-provider";
import { PreferencesProvider, usePrefsOptional } from "./preferences-provider";
import { ServiceWorkerRegistrar } from "@/components/pwa/pwa";
import { ErrorReporter } from "./error-reporter";
import { Fx } from "./fx";
import { OfflineNotice } from "@/components/shell/offline-notice";
import { ApiErrorLocalizer } from "./api-error-localizer";
import { z } from "zod";

// The CSP forbids eval, so Zod's compiled ("JIT") validators can never run in the browser. Saying so up front skips
// Zod's `Function("")` probe, which Trusted Types would otherwise report on every page that validates a form.
z.config({ jitless: true });

// The neon background loads after the page, in its own chunk, and only in the browser (it is a WebGL canvas).
const NeonField = dynamic(() => import("@/components/fx/neon-field"), { ssr: false });

export function Providers({ children, dir }: { children: React.ReactNode; dir: "ltr" | "rtl" }) {
  // Radix parts (tabs, menus) write their own dir attribute and default to left-to-right unless told otherwise.
  return (
    <Direction.Provider dir={dir}>
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange={false} storageKey="ozran.theme">
      <ApiErrorLocalizer />
      <OfflineNotice />
      <PreferencesProvider>
        <NetworkProvider>
          <SolanaWalletProvider>
            <AuthProvider>
              <TooltipProvider>
                {children}
                <ServiceWorkerRegistrar />
                <ErrorReporter />
                <Fx />
                <NeonField />
                <PrefToaster dir={dir} />
              </TooltipProvider>
            </AuthProvider>
          </SolanaWalletProvider>
        </NetworkProvider>
      </PreferencesProvider>
    </ThemeProvider>
    </Direction.Provider>
  );
}

function PrefToaster({ dir }: { dir: "ltr" | "rtl" }) {
  const { toastPosition } = usePrefsOptional();
  const side = dir === "rtl" ? "left" : "right";
  // On phones a top toast is easier to see above the bottom navigation.
  return <Toaster position={`${toastPosition}-${side}`} theme="system" richColors closeButton dir={dir} />;
}
