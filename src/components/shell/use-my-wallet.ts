"use client";
import { useMemo } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { useAuth } from "@/components/providers/auth-provider";

/**
 * The wallet whose balances and holdings a page shows: the one connected in this browser, otherwise the default wallet
 * of the signed-in account. After a sign-in through the Phantom app a phone's browser has no connected wallet at all,
 * and neither has a second device, so a page that only asks the browser wrongly says "connect a wallet" (BUG-049).
 * For reading only: signing needs `canSign`, and then `useWallet()`.
 */
export function useMyWallet() {
  const { publicKey } = useWallet();
  const { user } = useAuth();
  const own = user?.wallets.find((w) => w.isDefault) ?? user?.wallets[0];
  const address = publicKey?.toBase58() ?? own?.address ?? null;
  const key = useMemo(() => (address ? new PublicKey(address) : null), [address]);
  return { key, address, canSign: !!publicKey };
}
