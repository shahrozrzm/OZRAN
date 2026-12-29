import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { wordlist } from "@scure/bip39/wordlists/english.js";

const WORDS = new Set(wordlist);

/**
 * True when text looks like a wallet secret: 12+ BIP39 words in a row (a seed phrase), a base58 secret key or a JSON
 * keypair array (both checked to be a real ed25519 keypair, so transaction signatures still pass). Such messages are refused and never stored,
 * because no support agent ever needs them.
 */
export function looksLikeSecret(text: string): boolean {
  let run = 0;
  for (const w of text.toLowerCase().split(/[^a-z]+/)) {
    if (!w) continue;
    run = WORDS.has(w) ? run + 1 : 0;
    if (run >= 12) return true;
  }
  // A 64-byte base58 string is either a signature (fine to share) or a secret key: only a valid keypair is refused.
  for (const m of text.match(/[1-9A-HJ-NP-Za-km-z]{80,90}/g) ?? []) if (isKeypair(() => bs58.decode(m))) return true;
  for (const m of text.match(/\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/g) ?? []) if (isKeypair(() => Uint8Array.from(JSON.parse(m) as number[]))) return true;
  return false;
}

function isKeypair(bytes: () => Uint8Array): boolean {
  try { const b = bytes(); return b.length === 64 && !!Keypair.fromSecretKey(b); } catch { return false; }
}
