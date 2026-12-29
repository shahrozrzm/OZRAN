"use client";
import { useMemo } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import type { WalletError } from "@solana/wallet-adapter-base";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { mayAutoConnect } from "@/lib/client/account-device";
import { useNetwork } from "./network-provider";

/**
 * Phantom, Solflare and Backpack implement the Wallet Standard and are detected automatically,
 * so no legacy adapters are bundled. The Mobile Wallet Adapter is included by wallet-adapter-react.
 */
export function SolanaWalletProvider({ children }: { children: React.ReactNode }) {
  const { rpcEndpoint, network } = useNetwork();
  const t = useTranslations("wallet");
  const config = useMemo(
    () => ({
      commitment: "confirmed" as const,
      wsEndpoint: network === "mainnet" ? "wss://api.mainnet-beta.solana.com" : "wss://api.devnet.solana.com",
    }),
    [network],
  );
  return (
    <ConnectionProvider endpoint={rpcEndpoint} config={config}>
      <WalletProvider
        wallets={[]}
        autoConnect={mayAutoConnect}
        onError={(e: WalletError, adapter) => {
          // Phantom set to the other network cannot check the transaction, warns in red and refuses (BUG-090). The page
          // itself says that it was refused; this says what to change.
          if (e.name === "WalletSendTransactionError" && /phantom/i.test(adapter?.name ?? "")) toast.info(t(network === "devnet" ? "phantomDevnet" : "phantomMainnet"), { id: "phantom-network", duration: 20_000 });
          if (e.name === "WalletNotReadyError") return;
          if (/reject/i.test(e.message)) return;
          // Sign-in reports these itself, after it has tried the wallet's other way of signing in.
          if (e.name === "WalletSignMessageError" || e.name === "WalletSignInError") return;
          // A wallet that is locked, new or without a Solana account fails here, often with no text of its own.
          toast.error(e.name === "WalletConnectionError" || e.name === "WalletAccountError" ? t("connectFailed") : e.message || e.name);
        }}
      >
        {children}
      </WalletProvider>
    </ConnectionProvider>
  );
}
