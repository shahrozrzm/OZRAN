"use client";
import { useCallback, useMemo } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useAuth } from "@/components/providers/auth-provider";

/**
 * Server-built transactions only accept a wallet linked to the signed-in account. When the connected
 * wallet is not linked yet, `ensureLinked` asks the wallet to sign the one-time link message
 * (a message, never a transaction) instead of failing later with a server error.
 */
export function useLinkedWallet() {
  const { publicKey } = useWallet();
  const { user, signInWithWallet } = useAuth();
  const address = publicKey?.toBase58() ?? null;
  const linked = useMemo(() => !!address && !!user?.wallets.some((w) => w.address === address), [address, user]);
  const ensureLinked = useCallback(async () => {
    if (!address) throw new Error("WALLET_NOT_CONNECTED");
    if (linked) return;
    await signInWithWallet(user ? "link" : "login");
  }, [address, linked, user, signInWithWallet]);
  return { address, linked, ensureLinked };
}
