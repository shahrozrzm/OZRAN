import "server-only";
import { PublicKey } from "@solana/web3.js";
import { rpc } from "@/lib/server/rpc";
import { decodeMetadata, metadataPda } from "./metaplex";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "./constants";
import type { NetworkId } from "@/lib/env";

export interface ExpectedToken {
  network: NetworkId;
  wallet: string;
  mint: string;
  program: "SPL_TOKEN" | "TOKEN_2022";
  decimals: number;
  supply: bigint;
  /** Any of these addresses of the metadata file is right (all of them are the site's own). */
  uris: readonly string[];
  revokeMint: boolean;
  revokeFreeze: boolean;
  immutableMeta: boolean;
  fee: { lamports: bigint; treasury: string } | null;
}

type ParsedTx = {
  blockTime?: number | null;
  meta: { err: unknown; fee: number; preBalances: number[]; postBalances: number[] } | null;
  transaction: { message: { accountKeys: { pubkey: string; signer: boolean }[] } };
};
type MintInfo = { mintAuthority: string | null; freezeAuthority: string | null; decimals: number; supply: string; extensions?: { extension: string; state?: Record<string, unknown> }[] };

/**
 * `foreign`: the transaction exists but was not paid and signed by the creator wallet, so it is not the user's own
 * transaction (for example another user's signature was submitted). Nothing about it may be recorded for the user.
 */
export type VerifyResult = { status: "confirmed"; feeLamports: number; name: string; symbol: string; blockTime: number | null; platformFeePaid: bigint } | { status: "pending" } | { status: "failed"; reason: string; foreign?: true };

/**
 * Verifies a token-creation transaction against the chain — never against client-reported values.
 * Checks the tx succeeded and was signed by the creator wallet, then reads the mint account and
 * metadata and compares them with what the user requested (including authority choices and fee).
 */
export async function verifyTokenCreation(sig: string, e: ExpectedToken): Promise<VerifyResult> {
  const tx = await rpc<ParsedTx | null>(e.network, "getTransaction", [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]);
  if (!tx) return { status: "pending" };
  const keys = tx.transaction.message.accountKeys;
  // Checked before the on-chain result, so a failed transaction of someone else is reported as foreign, not as the user's.
  if (keys[0]?.pubkey !== e.wallet || !keys[0].signer) return { status: "failed", reason: "Transaction was not paid and signed by the creator wallet", foreign: true };
  if (tx.meta?.err) return { status: "failed", reason: "Transaction failed on-chain" };
  if (!keys.some((k) => k.pubkey === e.mint && k.signer)) return { status: "failed", reason: "Mint account was not created by this transaction" };

  // The fee is a separate transfer in the same transaction, so "paid" is the treasury's balance increase in it.
  let platformFeePaid = 0n;
  if (e.fee && e.fee.lamports > 0n) {
    const i = keys.findIndex((k) => k.pubkey === e.fee!.treasury);
    platformFeePaid = i >= 0 && tx.meta ? BigInt(tx.meta.postBalances[i] - tx.meta.preBalances[i]) : 0n;
    if (platformFeePaid < e.fee.lamports) return { status: "failed", reason: "Platform fee was not paid" };
  }

  const acc = await rpc<{ value: { owner: string; data: { parsed?: { type: string; info: MintInfo } } } | null }>(e.network, "getAccountInfo", [e.mint, { encoding: "jsonParsed", commitment: "confirmed" }]);
  const v = acc.value;
  const expectedOwner = e.program === "TOKEN_2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  if (!v || v.owner !== expectedOwner || v.data.parsed?.type !== "mint") return { status: "failed", reason: "Mint account not found or owned by the wrong program" };
  const m = v.data.parsed.info;
  if (m.decimals !== e.decimals) return { status: "failed", reason: "Decimals do not match" };
  const supply = BigInt(m.supply);
  if (supply !== e.supply && !(m.mintAuthority === e.wallet && supply > e.supply)) return { status: "failed", reason: "Supply does not match" };
  if (e.revokeMint ? m.mintAuthority !== null : m.mintAuthority !== e.wallet && m.mintAuthority !== null) return { status: "failed", reason: "Mint authority does not match the requested setting" };
  if (e.revokeFreeze ? m.freezeAuthority !== null : m.freezeAuthority !== e.wallet && m.freezeAuthority !== null) return { status: "failed", reason: "Freeze authority does not match the requested setting" };

  let name = "", symbol = "";
  if (e.program === "TOKEN_2022") {
    const md = m.extensions?.find((x) => x.extension === "tokenMetadata")?.state as { name: string; symbol: string; uri: string; updateAuthority: string | null } | undefined;
    if (!md || !e.uris.includes(md.uri)) return { status: "failed", reason: "Token metadata does not match" };
    if (e.immutableMeta && md.updateAuthority) return { status: "failed", reason: "Metadata is not immutable as requested" };
    // Metadata must be the mint's own, and an immutable token must not keep a pointer authority that could redirect it.
    const ptr = m.extensions?.find((x) => x.extension === "metadataPointer")?.state as { authority: string | null; metadataAddress: string | null } | undefined;
    if (!ptr || ptr.metadataAddress !== e.mint) return { status: "failed", reason: "Metadata pointer does not point to the mint" };
    if (e.immutableMeta && ptr.authority) return { status: "failed", reason: "Metadata pointer can still be changed" };
    ({ name, symbol } = md);
  } else {
    const r = await rpc<{ value: { data: [string, string] } | null }>(e.network, "getAccountInfo", [metadataPda(new PublicKey(e.mint)).toBase58(), { encoding: "base64", commitment: "confirmed" }]);
    if (!r.value) return { status: "failed", reason: "Metadata account not found" };
    const md = decodeMetadata(Buffer.from(r.value.data[0], "base64"));
    if (!e.uris.includes(md.uri)) return { status: "failed", reason: "Token metadata does not match" };
    if (e.immutableMeta && md.isMutable) return { status: "failed", reason: "Metadata is not immutable as requested" };
    ({ name, symbol } = md);
  }
  return { status: "confirmed", feeLamports: tx.meta?.fee ?? 0, name, symbol, blockTime: tx.blockTime ?? null, platformFeePaid };
}
