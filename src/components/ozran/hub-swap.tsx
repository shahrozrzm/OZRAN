"use client";
import { AccountArea } from "@/components/providers/account-area";
import { SwapForm } from "@/components/trade/swap-form";

/** The swap form with the wallet and account it needs. Loaded by `HubTrade` only when trading is open. */
export function HubSwap(props: React.ComponentProps<typeof SwapForm>) {
  return <AccountArea><SwapForm {...props} /></AccountArea>;
}
