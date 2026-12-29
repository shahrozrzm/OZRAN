import {
  ComputeBudgetProgram,
  PublicKey,
  SystemProgram,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  AuthorityType,
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMetadataPointerInstruction,
  createInitializeMint2Instruction,
  createMintToCheckedInstruction,
  createMintToInstruction,
  createSetAuthorityInstruction,
  getAssociatedTokenAddressSync,
  getMintLen,
  MINT_SIZE,
  TYPE_SIZE,
  LENGTH_SIZE,
} from "@solana/spl-token";
import { createInitializeInstruction, createUpdateAuthorityInstruction, pack, type TokenMetadata } from "@solana/spl-token-metadata";
import type { NetworkId } from "@/lib/env";
import { PRIORITY_MICRO_LAMPORTS, PRIORITY_UNITS } from "./constants";
import { createMetadataV3Instruction, updateMetadataV2Instruction } from "./metaplex";

/**
 * Builds the token-creation instructions. Pure and deterministic (no network I/O) so it is shared
 * by the browser (which signs) and by unit tests. The wallet is always payer, mint authority and
 * initial update authority; authorities are only revoked when the user explicitly opted in.
 */
export interface TokenPlan {
  program: "SPL_TOKEN" | "TOKEN_2022";
  name: string;
  symbol: string;
  uri: string;
  decimals: number;
  /** Supply in base units, minted once to the creator's associated token account. */
  supplyBaseUnits: bigint;
  revokeMint: boolean;
  revokeFreeze: boolean;
  immutableMetadata: boolean;
  fee?: { lamports: bigint; treasury: string } | null;
}

export const LIMITS = { name: 32, symbol: 10, uri: 200, maxDecimals: 9 } as const;

export function validatePlan(p: TokenPlan): string[] {
  const errs: string[] = [];
  if (!p.name.trim() || new TextEncoder().encode(p.name).length > LIMITS.name) errs.push("name");
  if (!p.symbol.trim() || new TextEncoder().encode(p.symbol).length > LIMITS.symbol) errs.push("symbol");
  if (!/^https:\/\//.test(p.uri) && !/^http:\/\/localhost(:\d+)?\//.test(p.uri)) errs.push("uri");
  if (p.uri.length > LIMITS.uri) errs.push("uri");
  if (!Number.isInteger(p.decimals) || p.decimals < 0 || p.decimals > LIMITS.maxDecimals) errs.push("decimals");
  if (p.supplyBaseUnits <= 0n || p.supplyBaseUnits > 18_446_744_073_709_551_615n) errs.push("supply");
  return errs;
}

/** Bytes the mint account needs: the account is created at `space` but funded for `rentBytes`. */
export function mintAccountSize(p: Pick<TokenPlan, "program" | "name" | "symbol" | "uri">, mint: PublicKey, wallet: PublicKey) {
  if (p.program === "SPL_TOKEN") return { space: MINT_SIZE, rentBytes: MINT_SIZE };
  const space = getMintLen([ExtensionType.MetadataPointer]);
  const md: TokenMetadata = { mint, updateAuthority: wallet, name: p.name, symbol: p.symbol, uri: p.uri, additionalMetadata: [] };
  return { space, rentBytes: space + TYPE_SIZE + LENGTH_SIZE + pack(md).length };
}

export function buildCreateTokenInstructions(p: TokenPlan, keys: { wallet: PublicKey; mint: PublicKey }, rentLamports: number, network: NetworkId = "devnet"): TransactionInstruction[] {
  const { wallet, mint } = keys;
  const programId = p.program === "TOKEN_2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const { space } = mintAccountSize(p, mint, wallet);
  const freezeAuthority = p.revokeFreeze ? null : wallet;
  const ix: TransactionInstruction[] = [ComputeBudgetProgram.setComputeUnitLimit({ units: PRIORITY_UNITS })];
  if (network === "mainnet") ix.push(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICRO_LAMPORTS }));

  ix.push(SystemProgram.createAccount({ fromPubkey: wallet, newAccountPubkey: mint, space, lamports: rentLamports, programId }));

  if (p.program === "TOKEN_2022") {
    // The pointer's authority could later redirect where metadata is read from, so "immutable" removes it too.
    ix.push(createInitializeMetadataPointerInstruction(mint, p.immutableMetadata ? null : wallet, mint, programId));
    ix.push(createInitializeMint2Instruction(mint, p.decimals, wallet, freezeAuthority, programId));
    ix.push(createInitializeInstruction({ programId, metadata: mint, updateAuthority: wallet, mint, mintAuthority: wallet, name: p.name, symbol: p.symbol, uri: p.uri }));
    if (p.immutableMetadata) ix.push(createUpdateAuthorityInstruction({ programId, metadata: mint, oldAuthority: wallet, newAuthority: null }));
  } else {
    ix.push(createInitializeMint2Instruction(mint, p.decimals, wallet, freezeAuthority, programId));
    ix.push(createMetadataV3Instruction({ mint, mintAuthority: wallet, payer: wallet, updateAuthority: wallet, data: { name: p.name, symbol: p.symbol, uri: p.uri }, isMutable: !p.immutableMetadata }));
  }

  const ata = getAssociatedTokenAddressSync(mint, wallet, false, programId);
  ix.push(createAssociatedTokenAccountIdempotentInstruction(wallet, ata, wallet, mint, programId));
  ix.push(createMintToInstruction(mint, ata, wallet, p.supplyBaseUnits, [], programId));
  if (p.revokeMint) ix.push(createSetAuthorityInstruction(mint, wallet, AuthorityType.MintTokens, null, [], programId));

  if (p.fee && p.fee.lamports > 0n) {
    ix.push(SystemProgram.transfer({ fromPubkey: wallet, toPubkey: new PublicKey(p.fee.treasury), lamports: p.fee.lamports }));
  }
  return ix;
}

/** Revoke a mint/freeze authority (explicit user action from token management). */
export function buildRevokeAuthorityInstruction(program: TokenPlan["program"], mint: PublicKey, wallet: PublicKey, which: "mint" | "freeze") {
  const programId = program === "TOKEN_2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  return createSetAuthorityInstruction(mint, wallet, which === "mint" ? AuthorityType.MintTokens : AuthorityType.FreezeAccount, null, [], programId);
}

/** Convert a decimal string ("1000000.5") to base units without floating point. */
export function parseAmount(v: string, decimals: number): bigint | null {
  const t = v.trim().replace(/[_\s]/g, "");
  // Commas only between full groups of three: "0,1" is one tenth to many people and must not be read as 1 (BUG-067).
  const s = /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, "") : t;
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [int, frac = ""] = s.split(".");
  if (frac.length > decimals) return null;
  return BigInt(int + frac.padEnd(decimals, "0"));
}

/**
 * Make metadata immutable (explicit user action): Metaplex isMutable=false; for Token-2022, the metadata update
 * authority and the metadata-pointer authority both go to none (each only if still set).
 */
export function buildMakeImmutableInstructions(program: TokenPlan["program"], mint: PublicKey, wallet: PublicKey, held: { update: boolean; pointer: boolean } = { update: true, pointer: false }) {
  if (program !== "TOKEN_2022") return [updateMetadataV2Instruction({ mint, updateAuthority: wallet, isMutable: false })];
  const ixs: TransactionInstruction[] = [];
  if (held.update) ixs.push(createUpdateAuthorityInstruction({ programId: TOKEN_2022_PROGRAM_ID, metadata: mint, oldAuthority: wallet, newAuthority: null }));
  if (held.pointer) ixs.push(createSetAuthorityInstruction(mint, wallet, AuthorityType.MetadataPointer, null, [], TOKEN_2022_PROGRAM_ID));
  return ixs;
}

export const U64_MAX = 18_446_744_073_709_551_615n;

/**
 * Mint more supply into the creator's own token account (explicit user action). Only possible while the wallet
 * still holds the mint authority; MintToChecked makes the program check the decimals too.
 */
export function buildMintMoreInstructions(program: TokenPlan["program"], mint: PublicKey, wallet: PublicKey, amount: bigint, decimals: number, currentSupply: bigint) {
  if (amount <= 0n) throw new Error("Amount must be positive");
  if (currentSupply + amount > U64_MAX) throw new Error("Total supply would exceed the maximum");
  const programId = program === "TOKEN_2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const ata = getAssociatedTokenAddressSync(mint, wallet, false, programId);
  return [
    createAssociatedTokenAccountIdempotentInstruction(wallet, ata, wallet, mint, programId),
    createMintToCheckedInstruction(mint, ata, wallet, amount, decimals, [], programId),
  ];
}
