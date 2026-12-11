/**
 * Fails if a tracked file contains a wallet secret: a JSON keypair array or base58 secret key that is a real ed25519
 * keypair, a PEM private key, or a 12+ word BIP39 phrase outside the known public test vectors.
 * Run: npx tsx scripts/scan-secrets.ts   (CI: security-scans workflow)
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { wordlist } from "@scure/bip39/wordlists/english.js";

const WORDS = new Set(wordlist);
/** Public BIP39 test vectors used on purpose in tests (never funded). */
const KNOWN_TEST_PHRASES = ["legal winner thank year wave sausage worth useful legal winner thank yellow", "abandon ability able about above absent absorb abstract absurd abuse access accident"];
const SKIP = /(^|\/)(node_modules|\.next|src\/generated|target)\/|\.(png|jpg|jpeg|gif|webp|ico|woff2?|ttf|so|lock|svg)$|package-lock\.json$/;

const isKeypair = (b: Uint8Array) => { try { return b.length === 64 && !!Keypair.fromSecretKey(b); } catch { return false; } };

export function findSecrets(text: string): string[] {
  const out: string[] = [];
  for (const m of text.match(/\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/g) ?? []) if (isKeypair(Uint8Array.from(JSON.parse(m) as number[]))) out.push("keypair array");
  for (const m of text.match(/[1-9A-HJ-NP-Za-km-z]{80,90}/g) ?? []) { try { if (isKeypair(bs58.decode(m))) out.push("base58 secret key"); } catch { /* not base58 */ } }
  if (/-----BEGIN (?:RSA |EC |OPENSSH |)PRIVATE KEY-----/.test(text)) out.push("PEM private key");
  // Seed phrases are 12/24 random words: any window of 12 consecutive BIP39 words with at least 11 distinct ones.
  let run: string[] = [];
  const check = () => {
    for (let i = 0; i + 12 <= run.length; i++) {
      const win = run.slice(i, i + 12);
      if (new Set(win).size >= 11 && !KNOWN_TEST_PHRASES.some((p) => run.join(" ").includes(p))) { out.push(`${run.length}-word BIP39 run`); return; }
    }
  };
  for (const w of text.toLowerCase().split(/[^a-z]+/)) {
    if (!w) continue;
    if (WORDS.has(w)) { run.push(w); continue; }
    check(); run = [];
  }
  check();
  return out;
}

if (process.argv[1]?.endsWith("scan-secrets.ts")) {
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter((f) => f && !SKIP.test(f));
  let bad = 0;
  for (const f of files) {
    try { if (statSync(f).size > 2_000_000) continue; } catch { continue; }
    const hits = findSecrets(readFileSync(f, "utf8"));
    if (hits.length) { bad++; console.error(`SECRET? ${f}: ${[...new Set(hits)].join(", ")}`); }
  }
  console.log(`scanned ${files.length} files; ${bad} flagged`);
  process.exit(bad ? 1 : 0);
}
