import "server-only";
import { PublicKey } from "@solana/web3.js";
import type { PumpState } from "@/lib/ozrn";
import { readU64LE } from "@/lib/solana/u64";
import { rpc } from "./rpc";

const PUMP_PROGRAM = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
/** Base units on sale on a new curve (docs/PUMP_PROGRAM_README.md of pump-fun/pump-public-docs): 793.1 million tokens. */
const ON_SALE = 793_100_000_000_000n;

/** A pump.fun `BondingCurve` account: 8 bytes of discriminator, five u64 (the third is what is left to sell), then `complete`. */
export function decodePumpCurve(data: Buffer): PumpState | null {
  if (data.length < 49) return null;
  const left = readU64LE(data, 24);
  const complete = data[48] === 1;
  // More left than a normal curve starts with: another kind of curve, so no share is shown.
  const soldPct = complete ? 100 : left > ON_SALE ? null : Number(((ON_SALE - left) * 1000n) / ON_SALE) / 10;
  return { complete, soldPct };
}

/** Where a token stands on pump.fun, read from Mainnet. null = it was not created there. */
export async function readPumpCurve(mint: string): Promise<PumpState | null> {
  const [curve] = PublicKey.findProgramAddressSync([Buffer.from("bonding-curve"), new PublicKey(mint).toBuffer()], PUMP_PROGRAM);
  const acc = (await rpc<{ value: { owner: string; data: [string, string] } | null }>("mainnet", "getAccountInfo", [curve.toBase58(), { encoding: "base64", commitment: "confirmed" }])).value;
  return acc?.owner === PUMP_PROGRAM.toBase58() ? decodePumpCurve(Buffer.from(acc.data[0], "base64")) : null;
}
