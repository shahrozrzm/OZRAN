import "server-only";
import { PublicKey } from "@solana/web3.js";
import { Swig } from "@swig-wallet/classic";
import type { NetworkId } from "@/lib/env";
import { rpc } from "@/lib/server/rpc";
import { SWIG_PROGRAM_ID } from "./automation";

/** Reads a Swig account from chain. Null when it does not exist or is not owned by the Swig program. */
export async function loadSwig(network: NetworkId, swigAddress: string): Promise<Swig | null> {
  const r = await rpc<{ value: { owner: string; data: [string, string] } | null }>(network, "getAccountInfo", [swigAddress, { encoding: "base64", commitment: "confirmed" }]);
  if (!r.value || r.value.owner !== SWIG_PROGRAM_ID) return null;
  return Swig.fromRawAccountData(new PublicKey(swigAddress), Uint8Array.from(Buffer.from(r.value.data[0], "base64")));
}
