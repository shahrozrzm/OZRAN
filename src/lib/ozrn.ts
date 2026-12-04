import { PublicKey } from "@solana/web3.js";

/**
 * The official $OZRN mint. Empty until the token is launched on pump.fun; set NEXT_PUBLIC_OZRN_MINT
 * (at build time) to the address announced on the official channels. Invalid values are ignored.
 */
function parseMint(v: string | undefined): string | null {
  if (!v) return null;
  try { return new PublicKey(v.trim()).toBase58(); } catch { return null; }
}
export const OZRN_MINT = parseMint(process.env.NEXT_PUBLIC_OZRN_MINT);
export const OZRN_SUPPLY = 1_000_000_000;
export const pumpFunUrl = (mint: string) => `https://pump.fun/coin/${mint}`;
