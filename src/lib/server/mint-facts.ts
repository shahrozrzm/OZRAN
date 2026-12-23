import "server-only";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { decodeMetadata, metadataPda } from "@/lib/solana/metaplex";
import type { OzrnOnChain } from "@/lib/ozrn";
import { rpc } from "./rpc";

export type MintFacts = OzrnOnChain;
type ParsedMint = { value: { owner: string; data: { parsed?: { type: string; info: { decimals: number; supply: string; mintAuthority: string | null; freezeAuthority: string | null; extensions?: { extension: string; state?: Record<string, unknown> }[] } } } } | null };

/** A token as Mainnet has it now: the source of truth for every on-chain field we show. null = not a token mint. */
export async function readMint(mint: string): Promise<MintFacts | null> {
  const acc = (await rpc<ParsedMint>("mainnet", "getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "finalized" }])).value;
  const info = acc?.data.parsed?.type === "mint" ? acc.data.parsed.info : null;
  const program = acc?.owner === TOKEN_PROGRAM_ID.toBase58() ? "SPL_TOKEN" : acc?.owner === TOKEN_2022_PROGRAM_ID.toBase58() ? "TOKEN_2022" : null;
  if (!info || !program) return null;
  const base = { program, decimals: info.decimals, supply: info.supply, mintAuthority: info.mintAuthority, freezeAuthority: info.freezeAuthority } as const;
  const ext = info.extensions?.find((e) => e.extension === "tokenMetadata")?.state as { name?: string; symbol?: string; uri?: string; updateAuthority?: string | null } | undefined;
  if (ext) return { ...base, name: ext.name ?? null, symbol: ext.symbol ?? null, uri: ext.uri ?? null, updateAuthority: ext.updateAuthority ?? null };
  const md = (await rpc<{ value: { data: [string, string] } | null }>("mainnet", "getAccountInfo", [metadataPda(new PublicKey(mint)).toBase58(), { encoding: "base64", commitment: "finalized" }])).value;
  if (!md) return { ...base, name: null, symbol: null, uri: null, updateAuthority: null };
  const d = decodeMetadata(Buffer.from(md.data[0], "base64"));
  return { ...base, name: d.name, symbol: d.symbol, uri: d.uri, updateAuthority: d.isMutable ? d.updateAuthority : null };
}
