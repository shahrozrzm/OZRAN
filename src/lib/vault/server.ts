import "server-only";
/** Chain reads for the trading vault (devnet). */
import { PublicKey } from "@solana/web3.js";
import type { NetworkId } from "@/lib/env";
import { rpc } from "@/lib/server/rpc";
import {
  decodeFeeConfig, decodePosition, decodeTerms, decodeVault, feeConfigAddress, positionAddress, termsAddress, vaultDeployment,
  type FeeConfigState, type PositionState, type TermsState, type VaultState,
} from "./program";

type Raw = { value: { owner: string; data: [string, string] } | null };
async function programAccount(network: NetworkId, address: PublicKey) {
  const d = vaultDeployment(network);
  if (!d) return null;
  const r = await rpc<Raw>(network, "getAccountInfo", [address.toBase58(), { encoding: "base64", commitment: "confirmed" }]);
  if (!r.value || r.value.owner !== d.programId.toBase58()) return null;
  return Buffer.from(r.value.data[0], "base64");
}

export async function loadVault(network: NetworkId, address: PublicKey): Promise<VaultState | null> {
  const b = await programAccount(network, address);
  try { return b ? decodeVault(b) : null; } catch { return null; }
}

export async function loadPosition(network: NetworkId, vault: PublicKey, mint: PublicKey): Promise<PositionState | null> {
  const d = vaultDeployment(network);
  if (!d) return null;
  const b = await programAccount(network, positionAddress(d.programId, vault, mint));
  try { return b ? decodePosition(b) : null; } catch { return null; }
}

/** Stage C: the config's OZRAN fee (null until the admin has set it). */
export async function loadFeeConfig(network: NetworkId, config: PublicKey): Promise<FeeConfigState | null> {
  const d = vaultDeployment(network);
  if (!d) return null;
  const b = await programAccount(network, feeConfigAddress(d.programId, config));
  try { return b ? decodeFeeConfig(b) : null; } catch { return null; }
}

/** Stage C: what the vault's owner accepted (null until they have signed it once). */
export async function loadTerms(network: NetworkId, vault: PublicKey): Promise<TermsState | null> {
  const d = vaultDeployment(network);
  if (!d) return null;
  const b = await programAccount(network, termsAddress(d.programId, vault));
  try { return b ? decodeTerms(b) : null; } catch { return null; }
}
