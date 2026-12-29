"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { useMyWallet } from "@/components/shell/use-my-wallet";
import { NATIVE_MINT } from "@/lib/solana/constants";
import { notRateLimited, readWithRetry } from "@/lib/client/read-retry";

/**
 * Balance of a mint in the wallet of `useMyWallet`, in base units (native SOL for the wrapped-SOL mint), read from the RPC.
 * A failed read is tried again a few times (BUG-021); if every try fails, the last balance read for the same
 * wallet and mint stays. Only the newest read may set the balance, and a balance never shows for another
 * wallet or mint than the one it was read for.
 */
export function useTokenBalance(mint: string | null | undefined) {
  const { connection } = useConnection();
  const { key: publicKey } = useMyWallet();
  const key = publicKey && mint ? `${publicKey.toBase58()}:${mint}` : null;
  const [read, setRead] = useState<{ key: string; balance: bigint | null } | null>(null);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const id = ++seq.current;
    if (!publicKey || !mint) return;
    const r = await readWithRetry(async () => {
      if (mint === NATIVE_MINT) return BigInt(await connection.getBalance(publicKey, "confirmed"));
      const res = await connection.getParsedTokenAccountsByOwner(publicKey, { mint: new PublicKey(mint) }, "confirmed");
      return res.value.reduce((s, a) => s + BigInt((a.account.data.parsed as { info: { tokenAmount: { amount: string } } }).info.tokenAmount.amount), 0n);
    }, { stopped: () => seq.current !== id, retryable: notRateLimited });
    if (seq.current !== id) return;
    const at = `${publicKey.toBase58()}:${mint}`;
    // An unanswered read keeps the balance known before; without one it is `failed`, so a form can offer another try.
    if (r.ok) setRead({ key: at, balance: r.value }); else setRead((was) => (was?.key === at ? was : { key: at, balance: null }));
  }, [connection, publicKey, mint]);
  useEffect(() => {
    const counter = seq;
    void load();
    // A newer read, a changed wallet or mint, or unmount: the pending read and its retries are dropped.
    return () => { counter.current++; };
  }, [load]);
  const mine = read && read.key === key ? read : null;
  return { balance: mine?.balance ?? null, failed: mine?.balance === null, refresh: load };
}
