import type { NetworkId } from "@/lib/env";

/**
 * OZRAN's own wallets, one per purpose, so money for one thing is never mixed with another. An address is added here in a
 * reviewed commit once the wallet exists (a Squads multisig for everything that holds more than fees; see
 * docs/SQUADS_OWNER_REHEARSAL.md). null = it does not exist, and the page says so. The fee wallet comes from the server's
 * PLATFORM_FEE_TREASURY, the address fees are really sent to.
 */
export const WALLET_PURPOSES = ["fees", "treasury", "liquidity", "development"] as const;
export type WalletPurpose = (typeof WALLET_PURPOSES)[number];
export const OFFICIAL_WALLETS: Record<Exclude<WalletPurpose, "fees">, string | null> = { treasury: null, liquidity: null, development: null };

export type Movement = { signature: string; at: string | null; lamports: string };
export type OfficialWallet = {
  purpose: WalletPurpose; network: NetworkId; address: string | null;
  /** null = could not be read now. */
  lamports: string | null; movements: Movement[] | null;
};

type ParsedTx = {
  blockTime?: number | null;
  meta: { err: unknown; preBalances: number[]; postBalances: number[]; /** Only with "json" encoding; "jsonParsed" has them among the keys. */ loadedAddresses?: { writable: string[]; readonly: string[] } } | null;
  transaction: { message: { accountKeys: (string | { pubkey: string })[] } };
} | null;
/** The change of an account's SOL in a transaction; null when it failed or did not touch the account's SOL. */
export function solChange(tx: ParsedTx, address: string): number | null {
  if (!tx?.meta || tx.meta.err) return null;
  const looked = tx.meta.loadedAddresses;
  const i = [...tx.transaction.message.accountKeys, ...(looked?.writable ?? []), ...(looked?.readonly ?? [])].findIndex((k) => (typeof k === "string" ? k : k.pubkey) === address);
  const change = i < 0 ? 0 : tx.meta.postBalances[i] - tx.meta.preBalances[i];
  return change || null;
}
export type { ParsedTx };
