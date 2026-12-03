"use client";
import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { NATIVE_MINT } from "@/lib/solana/constants";

/** Wallet balance of a mint in base units (native SOL for the wrapped-SOL mint), read from the RPC. */
export function useTokenBalance(mint: string | null | undefined) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [balance, setBalance] = useState<bigint | null>(null);
  const load = useCallback(async () => {
    if (!publicKey || !mint) return setBalance(null);
    try {
      if (mint === NATIVE_MINT) return setBalance(BigInt(await connection.getBalance(publicKey, "confirmed")));
      const r = await connection.getParsedTokenAccountsByOwner(publicKey, { mint: new PublicKey(mint) }, "confirmed");
      setBalance(r.value.reduce((s, a) => s + BigInt((a.account.data.parsed as { info: { tokenAmount: { amount: string } } }).info.tokenAmount.amount), 0n));
    } catch { setBalance(null); }
  }, [connection, publicKey, mint]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- balance is read from the RPC (external system)
  useEffect(() => { void load(); }, [load]);
  return { balance, refresh: load };
}
