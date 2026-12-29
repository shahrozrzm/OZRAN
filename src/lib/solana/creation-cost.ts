import type { PublicKey } from "@solana/web3.js";
import type { NetworkId } from "@/lib/env";
import { PRIORITY_LAMPORTS, SIGNATURE_LAMPORTS } from "./constants";
import { mintAccountSize, type TokenPlan } from "./token-builder";

/**
 * Everything a new token costs the person who creates it (CR-09). tests/integration/token-builder.svm.test.ts runs the
 * real programs and checks that the wallet pays exactly this.
 */

/** The wallet and the new mint both sign the creation. */
const CREATION_SIGNATURES = 2n;
/** What the Metaplex Token Metadata program keeps for itself when it stores a token's details. Standard (SPL) tokens only. */
export const METAPLEX_FEE_LAMPORTS = 10_000_000n;
/** Bytes of the accounts a standard token opens: the mint, the creator's token account, and the details at Metaplex. */
export const STANDARD_TOKEN_SIZES = [82, 165, 607] as const;
const TOKEN_2022_ACCOUNT = 170;

/** Bytes of each account a creation opens; the network asks a deposit for every one of them. */
export function creationAccountSizes(p: Pick<TokenPlan, "program" | "name" | "symbol" | "uri">, mint: PublicKey, wallet: PublicKey): number[] {
  return p.program === "TOKEN_2022" ? [mintAccountSize(p, mint, wallet).rentBytes, TOKEN_2022_ACCOUNT] : [...STANDARD_TOKEN_SIZES];
}

export function creationCost(program: TokenPlan["program"], rent: bigint, platform: bigint, on: NetworkId = "devnet") {
  const network = SIGNATURE_LAMPORTS * CREATION_SIGNATURES + (on === "mainnet" ? PRIORITY_LAMPORTS : 0n);
  const metaplex = program === "SPL_TOKEN" ? METAPLEX_FEE_LAMPORTS : 0n;
  return { rent, network, metaplex, platform, total: rent + network + metaplex + platform };
}
