import "server-only";
import { PublicKey } from "@solana/web3.js";
import { rpc } from "./rpc";
import { decodeMetadata, metadataPda } from "@/lib/solana/metaplex";
import type { NetworkId } from "@/lib/env";

type MintInfo = { mintAuthority: string | null; freezeAuthority: string | null; supply: string; decimals: number; extensions?: { extension: string; state?: Record<string, unknown> }[] };

/** Current on-chain authority state of a mint, read from the RPC (source of truth for management actions). */
export async function readMintState(network: NetworkId, mint: string, program: "SPL_TOKEN" | "TOKEN_2022") {
  const acc = await rpc<{ value: { data: { parsed?: { info: MintInfo } } } | null }>(network, "getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }]);
  const info = acc.value?.data.parsed?.info;
  if (!info) return null;
  let updateAuthority: string | null = null;
  let pointerAuthority: string | null = null;
  let isMutable = false;
  if (program === "TOKEN_2022") {
    const md = info.extensions?.find((e) => e.extension === "tokenMetadata")?.state as { updateAuthority?: string | null } | undefined;
    const ptr = info.extensions?.find((e) => e.extension === "metadataPointer")?.state as { authority?: string | null; metadataAddress?: string | null } | undefined;
    updateAuthority = md?.updateAuthority ?? null;
    pointerAuthority = ptr?.authority ?? null;
    // Metadata can still change if anyone can update it, or can repoint the mint to other metadata.
    isMutable = !!updateAuthority || !!pointerAuthority || (ptr?.metadataAddress ?? mint) !== mint;
  } else {
    const r = await rpc<{ value: { data: [string, string] } | null }>(network, "getAccountInfo", [metadataPda(new PublicKey(mint)).toBase58(), { encoding: "base64", commitment: "confirmed" }]);
    if (r.value) {
      const md = decodeMetadata(Buffer.from(r.value.data[0], "base64"));
      updateAuthority = md.updateAuthority;
      isMutable = md.isMutable;
    }
  }
  return { mintAuthority: info.mintAuthority, freezeAuthority: info.freezeAuthority, supply: info.supply, decimals: info.decimals, updateAuthority: updateAuthority ?? pointerAuthority, isMutable, pointerAuthority, hasUpdateAuthority: !!updateAuthority };
}
