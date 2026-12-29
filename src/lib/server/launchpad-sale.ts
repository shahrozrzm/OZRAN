import "server-only";
import { PublicKey } from "@solana/web3.js";
import { rpc } from "./rpc";
import { cached } from "@/lib/market/cache";
import { LAUNCHPAD_PROGRAM_ID, decodeSale, type SaleState } from "@/lib/launchpad/program";
import type { NetworkId } from "@/lib/env";

type RawAcc = { value: { data: [string, string]; owner: string; executable: boolean } | null };

/** Whether the sale program is actually deployed (executable) on this network. Cached 60s. */
export function programDeployed(network: NetworkId) {
  return cached(`launchpad:deployed:${network}`, 60_000, async () => {
    const r = await rpc<RawAcc>(network, "getAccountInfo", [LAUNCHPAD_PROGRAM_ID, { encoding: "base64" }]);
    return !!r.value?.executable;
  });
}

const lastKnownDeployed = new Map<NetworkId, boolean>();

/**
 * The program's deployment status for pages and the cron: true/false as read from the chain, else the last value read
 * in this process, else null ("could not check"). An RPC error is never reported as "not deployed".
 */
export async function programDeployedOrUnknown(network: NetworkId): Promise<boolean | null> {
  try {
    const v = await programDeployed(network);
    lastKnownDeployed.set(network, v);
    return v;
  } catch {
    return lastKnownDeployed.get(network) ?? null;
  }
}

/** Reads and decodes a sale account. Returns null unless it is owned by the launchpad program and has the Sale layout. */
export async function readSale(network: NetworkId, address: string): Promise<SaleState | null> {
  const r = await rpc<RawAcc>(network, "getAccountInfo", [address, { encoding: "base64", commitment: "confirmed" }]);
  if (!r.value || r.value.owner !== LAUNCHPAD_PROGRAM_ID) return null;
  return decodeSale(new PublicKey(address), Buffer.from(r.value.data[0], "base64"));
}

/** `getMultipleAccounts` takes at most 100 addresses. */
export const ACCOUNTS_PER_CALL = 100;

/** Many sale accounts with one call per 100 addresses. An address that is not a readable sale is left out. */
export async function readSales(network: NetworkId, addresses: string[]): Promise<Map<string, SaleState>> {
  const out = new Map<string, SaleState>();
  for (let i = 0; i < addresses.length; i += ACCOUNTS_PER_CALL) {
    const part = addresses.slice(i, i + ACCOUNTS_PER_CALL);
    const r = await rpc<{ value: RawAcc["value"][] }>(network, "getMultipleAccounts", [part, { encoding: "base64", commitment: "confirmed" }]);
    part.forEach((address, k) => {
      const a = r.value[k];
      const s = a && a.owner === LAUNCHPAD_PROGRAM_ID ? decodeSale(new PublicKey(address), Buffer.from(a.data[0], "base64")) : null;
      if (s) out.set(address, s);
    });
  }
  return out;
}
