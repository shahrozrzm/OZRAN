"use client";
import { ThemeProvider } from "next-themes";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NetworkProvider } from "./network-provider";
import { SolanaWalletProvider } from "./wallet-provider";
import { AuthProvider } from "./auth-provider";
import { PreferencesProvider } from "./preferences-provider";
import { ServiceWorkerRegistrar } from "@/components/pwa/pwa";

export function Providers({ children, dir }: { children: React.ReactNode; dir: "ltr" | "rtl" }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange={false} storageKey="ozran.theme">
      <PreferencesProvider>
        <NetworkProvider>
          <SolanaWalletProvider>
            <AuthProvider>
              <TooltipProvider>
                {children}
                <ServiceWorkerRegistrar />
                <Toaster position={dir === "rtl" ? "bottom-left" : "bottom-right"} theme="system" richColors closeButton dir={dir} />
              </TooltipProvider>
            </AuthProvider>
          </SolanaWalletProvider>
        </NetworkProvider>
      </PreferencesProvider>
    </ThemeProvider>
  );
}
