"use client";
import { ThemeProvider } from "next-themes";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NetworkProvider } from "./network-provider";
import { SolanaWalletProvider } from "./wallet-provider";
import { AuthProvider } from "./auth-provider";
import { PreferencesProvider, usePrefsOptional } from "./preferences-provider";
import { ServiceWorkerRegistrar } from "@/components/pwa/pwa";
import { ErrorReporter } from "./error-reporter";
import { Fx } from "./fx";
import { ApiErrorLocalizer } from "./api-error-localizer";

export function Providers({ children, dir }: { children: React.ReactNode; dir: "ltr" | "rtl" }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange={false} storageKey="ozran.theme">
      <ApiErrorLocalizer />
      <PreferencesProvider>
        <NetworkProvider>
          <SolanaWalletProvider>
            <AuthProvider>
              <TooltipProvider>
                {children}
                <ServiceWorkerRegistrar />
                <ErrorReporter />
                <Fx />
                <PrefToaster dir={dir} />
              </TooltipProvider>
            </AuthProvider>
          </SolanaWalletProvider>
        </NetworkProvider>
      </PreferencesProvider>
    </ThemeProvider>
  );
}

function PrefToaster({ dir }: { dir: "ltr" | "rtl" }) {
  const { toastPosition } = usePrefsOptional();
  const side = dir === "rtl" ? "left" : "right";
  // On phones a top toast is easier to see above the bottom navigation.
  return <Toaster position={`${toastPosition}-${side}`} theme="system" richColors closeButton dir={dir} />;
}
