"use client";
import { z } from "zod";
import { SolanaWalletProvider } from "./wallet-provider";
import { AuthProvider } from "./auth-provider";
import { ConfirmProvider } from "@/components/ui/confirm";

// The CSP forbids eval, so Zod's compiled ("JIT") validators can never run in the browser. Saying so up front skips
// Zod's `Function("")` probe, which Trusted Types would otherwise report on every page that validates a form.
z.config({ jitless: true });

/**
 * Wallet connection and signed-in account, for the parts of the site that use them: the app and sign-in.
 * Public pages stay outside, so a visitor who only reads downloads no wallet code and asks for no session. Where a
 * public page has a wallet button, it loads this on use (`LazyWalletButton`, `HubSwap`).
 */
export function AccountArea({ children }: { children: React.ReactNode }) {
  return <SolanaWalletProvider><AuthProvider><ConfirmProvider>{children}</ConfirmProvider></AuthProvider></SolanaWalletProvider>;
}
