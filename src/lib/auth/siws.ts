import nacl from "tweetnacl";
import bs58 from "bs58";

/**
 * Sign-In-With-Solana style message. Pure functions — shared by client, server and tests.
 * No "Chain ID" line: signing in is not tied to a network, and wallets such as Phantom refuse to show
 * the request when that line differs from the network the wallet is set to.
 */
export interface SiwsFields {
  domain: string;
  address: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
  statement: string;
}

export const SIWS_STATEMENT =
  "Sign in to OZRAN. This request will not trigger a blockchain transaction or cost any fees.";

export function buildSiwsMessage(f: SiwsFields) {
  return [
    `${f.domain} wants you to sign in with your Solana account:`,
    f.address,
    "",
    f.statement,
    "",
    `URI: https://${f.domain}`,
    "Version: 1",
    `Nonce: ${f.nonce}`,
    `Issued At: ${f.issuedAt}`,
    `Expiration Time: ${f.expirationTime}`,
  ].join("\n");
}

const SIWS_TEXT = /^(?<domain>[^\n]+) wants you to sign in with your Solana account:\n(?<address>[^\n]+)\n\n(?<statement>[^\n]+)\n\nURI: (?<uri>[^\n]+)\nVersion: (?<version>[^\n]+)\nNonce: (?<nonce>[^\n]+)\nIssued At: (?<issuedAt>[^\n]+)\nExpiration Time: (?<expirationTime>[^\n]+)$/;

export type SignInInput = { domain: string; address: string; statement: string; uri: string; version: string; nonce: string; issuedAt: string; expirationTime: string };

/**
 * The fields of a message made by `buildSiwsMessage`, for a wallet's own "sign in" request. The wallet writes the text
 * itself from these fields, in the standard's order, so the text it signs is the one the server stored.
 */
export function signInInput(message: string): SignInInput | null {
  const g = SIWS_TEXT.exec(message)?.groups;
  return g ? ({ ...g } as SignInInput) : null;
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;

/** Validates that a string is a 32-byte base58 public key (any Solana address, on or off curve). */
export function isValidSolanaAddress(address: string): boolean {
  if (typeof address !== "string" || address.length < 32 || address.length > 44 || !BASE58.test(address)) return false;
  try {
    return bs58.decode(address).length === 32;
  } catch {
    return false;
  }
}

export function verifySolanaSignature(message: string, signatureB58: string, address: string): boolean {
  if (!isValidSolanaAddress(address)) return false;
  let sig: Uint8Array;
  try {
    sig = bs58.decode(signatureB58);
  } catch {
    return false;
  }
  if (sig.length !== 64) return false;
  return nacl.sign.detached.verify(new TextEncoder().encode(message), sig, bs58.decode(address));
}
