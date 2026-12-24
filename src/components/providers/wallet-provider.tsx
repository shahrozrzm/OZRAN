"use client";
import { useMemo } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import type { WalletError } from "@solana/wallet-adapter-base";
import { toast } from "sonner";
import { useNetwork } from "./network-provider";

/**
 * Phantom, Solflare and Backpack implement the Wallet Standard and are detected automatically,
 * so no legacy adapters are bundled. The Mobile Wallet Adapter is included by wallet-adapter-react.
 */
export function SolanaWalletProvider({ children }: { children: React.ReactNode }) {
  const { rpcEndpoint, network } = useNetwork();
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
        autoConnect
        onError={(e: WalletError) => {
          if (e.name === "WalletNotReadyError") return;
          if (/reject/i.test(e.message)) return;
          // Sign-in reports these itself, after it has tried the wallet's other way of signing in.
          if (e.name === "WalletSignMessageError" || e.name === "WalletSignInError") return;
          toast.error(e.message || e.name);
        }}
      >
        {children}
      </WalletProvider>
    </ConnectionProvider>
  );
}
