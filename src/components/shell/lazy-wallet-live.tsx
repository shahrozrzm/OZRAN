"use client";
import { AccountArea } from "@/components/providers/account-area";
import { WalletButton } from "./wallet-button";

/** The real wallet button with everything it needs. Loaded by `LazyWalletButton` only. */
export function LazyWalletLive(props: React.ComponentProps<typeof WalletButton>) {
  return <AccountArea><WalletButton account {...props} /></AccountArea>;
}
