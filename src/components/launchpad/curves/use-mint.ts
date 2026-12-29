"use client";
import { useCallback, useEffect, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { isValidSolanaAddress } from "@/lib/auth/siws";
import { notRateLimited, readWithRetry } from "@/lib/client/read-retry";

export type MintInfo = { decimals: number; supply: bigint; mintAuthority: string | null; freezeAuthority: string | null; program: PublicKey };
type Parsed = { parsed?: { type?: string; info?: { decimals: number; supply: string; mintAuthority: string | null; freezeAuthority: string | null } } } | undefined;

/**
 * A token's mint account, read from the chain. What is returned always belongs to this mint on this network: with the
 * decimals of the token looked at before, a lock was made for a thousand or a millionth of the amount typed (BUG-072).
 * `missing`: the chain says there is no such token. `failed`: the chain did not answer.
 */
export function useMint(mint: string | null) {
  const { connection } = useConnection();
  const key = mint && isValidSolanaAddress(mint) ? `${connection.rpcEndpoint}:${mint}` : null;
  const [read, setRead] = useState<{ key: string; info: MintInfo | "missing" | "failed" } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!key || !mint) return;
    let live = true;
    void readWithRetry(() => connection.getParsedAccountInfo(new PublicKey(mint)), { stopped: () => !live, retryable: notRateLimited }).then((r) => {
      if (!live) return;
      if (!r.ok) return setRead({ key, info: "failed" });
      const acc = r.value.value;
      const p = (acc?.data as Parsed)?.parsed;
      setRead({ key, info: !acc || p?.type !== "mint" || !p.info ? "missing" : { decimals: p.info.decimals, supply: BigInt(p.info.supply), mintAuthority: p.info.mintAuthority, freezeAuthority: p.info.freezeAuthority, program: acc.owner } });
    });
    return () => { live = false; };
  }, [connection, mint, key, tries]);
  const info = read && read.key === key ? read.info : null;
  return {
    info: info && typeof info === "object" ? info : null,
    missing: info === "missing", failed: info === "failed",
    retry: useCallback(() => { setRead(null); setTries((n) => n + 1); }, []),
  };
}
