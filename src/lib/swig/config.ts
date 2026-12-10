import "server-only";
/**
 * Server switches for automated copy-trading (option 5a). Everything defaults to OFF.
 *
 *  - COPY_AUTOMATION_NETWORKS: comma list of networks where the executor may run, e.g. "devnet". Empty = off.
 *  - SWIG_EXECUTOR_KEY: the executor's own key (JSON array of 64 numbers, or the base58 string wallets such as
 *    Phantom export), set only as a Worker/GitHub secret by the
 *    operator. It is a hot key with no access to users' wallets beyond the capped role each user grants on-chain.
 *    It pays network fees for the trades it sends, so it holds a small SOL balance and nothing else.
 *
 * Mainnet is refused in code, whatever the variables say, until the audit gate in docs/MAINNET_DEPLOYMENT.md is passed
 * and this constant is changed in a reviewed commit.
 */
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import type { NetworkId } from "@/lib/env";

export const MAINNET_AUTOMATION_ALLOWED = false;

export function automationNetworks(env: Record<string, string | undefined> = process.env): NetworkId[] {
  const want = (env.COPY_AUTOMATION_NETWORKS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const out: NetworkId[] = [];
  if (want.includes("devnet")) out.push("devnet");
  if (want.includes("mainnet") && MAINNET_AUTOMATION_ALLOWED) out.push("mainnet");
  return out;
}

let cached: { raw: string; key: Keypair | null } | null = null;
/** The executor key, or null when it is not configured or malformed. Never logged, never returned by any API. */
export function executorKeypair(env: Record<string, string | undefined> = process.env): Keypair | null {
  const raw = env.SWIG_EXECUTOR_KEY ?? "";
  if (cached?.raw === raw) return cached.key;
  let key: Keypair | null = null;
  // Pasted values often carry spaces, a newline or quotes around them.
  const text = raw.trim().replace(/^["']|["']$/g, "").trim();
  try {
    const bytes = (text.startsWith("[") ? JSON.parse(text) : Array.from(bs58.decode(text))) as unknown;
    // fromSecretKey checks that the second half is the public key of the first, so random bytes are refused.
    if (Array.isArray(bytes) && bytes.length === 64 && bytes.every((b) => Number.isInteger(b) && b >= 0 && b < 256)) key = Keypair.fromSecretKey(Uint8Array.from(bytes));
  } catch { key = null; }
  cached = { raw, key };
  return key;
}

/** Public status for the UI: which networks run, and which public key users grant the role to. */
export function automationStatus(network: NetworkId) {
  const key = executorKeypair();
  const on = automationNetworks().includes(network) && key != null;
  return { available: on, executor: on ? key!.publicKey.toBase58() : null, mainnetAllowed: MAINNET_AUTOMATION_ALLOWED };
}
