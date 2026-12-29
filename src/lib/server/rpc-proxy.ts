import { Errors } from "./api-errors";
import { rpcUrlFor, type NetworkId } from "@/lib/env";

/**
 * Core of the browser's JSON-RPC proxy (/api/rpc/[network]). Framework-free and database-free: the Next.js route and
 * the Worker's fast path (src/lib/server/edge-fast.ts) run the same checks from here. It never signs anything.
 */
export const RPC_ALLOWED = new Set([
  "getAccountInfo", "getBalance", "getBlockHeight", "getEpochInfo", "getFeeForMessage", "getGenesisHash",
  "getHealth", "getLatestBlockhash", "getMinimumBalanceForRentExemption", "getMultipleAccounts",
  "getParsedAccountInfo", "getProgramAccounts", "getRecentPrioritizationFees", "getSignatureStatuses",
  "getSignaturesForAddress", "getSlot", "getTokenAccountBalance", "getTokenAccountsByOwner",
  "getTokenLargestAccounts", "getTokenSupply", "getTransaction", "getVersion", "isBlockhashValid",
  "sendTransaction", "simulateTransaction",
]);
export const RPC_MAX_BODY = 1_500_000;
export const RPC_MAX_BATCH = 20;
/** Per-IP budgets: every call, then tighter ones for sends and for whole-program scans (expensive upstream). */
export const RPC_LIMITS = {
  all: { prefix: "rpc", limit: 240, windowMs: 60_000 },
  sendTransaction: { prefix: "rpc-send", limit: 30, windowMs: 60_000 },
  getProgramAccounts: { prefix: "rpc-gpa", limit: 40, windowMs: 60_000 },
} as const;

/** Parses and checks a JSON-RPC body (single call or batch). Returns the method names in order. Throws ApiError. */
export function rpcMethods(text: string): string[] {
  if (text.length > RPC_MAX_BODY) throw Errors.badRequest("Request too large");
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw Errors.badRequest("Invalid JSON-RPC body");
  }
  const calls = Array.isArray(payload) ? payload : [payload];
  if (calls.length > RPC_MAX_BATCH) throw Errors.badRequest("Batch too large");
  return calls.map((c) => {
    const method = (c as { method?: unknown })?.method;
    if (typeof method !== "string" || !RPC_ALLOWED.has(method)) throw Errors.forbidden(`RPC method not allowed: ${String(method)}`);
    return method;
  });
}


export const PUBLIC_RPC: Record<NetworkId, string> = { devnet: "https://api.devnet.solana.com", mainnet: "https://api.mainnet-beta.solana.com" };

/** The configured endpoint refuses its key, is over its quota, or is down: another one may still answer. */
const endpointDown = (status: number) => status === 401 || status === 403 || status === 429 || status >= 500;

/**
 * A node that is a moment behind refuses a signed transaction before passing it on, because it does not know its blockhash
 * yet (BUG-145). Only that answer is asked again: nothing was sent, and the same signed bytes can never count twice.
 */
async function sendSigned(ask: () => Promise<Response>, waits = [600, 1_200]): Promise<Response> {
  for (let i = 0; ; i++) {
    const r = await ask();
    const body = await r.text();
    if (i === waits.length || !/"BlockhashNotFound"|Blockhash not found/.test(body)) return new Response(body, { status: r.status, headers: { "Content-Type": "application/json" } });
    await new Promise((done) => setTimeout(done, waits[i]));
  }
}

/**
 * Sends the already-checked body to the network's RPC and streams the answer back. When the configured endpoint does not
 * serve a read, the public one is asked, as the server's own calls do (BUG-136): otherwise balances, checks before signing
 * and confirmations would all stop with it. A body with a `sendTransaction` is never sent to another endpoint.
 */
export async function forwardRpc(network: NetworkId, text: string, methods: string[]): Promise<Response> {
  const ask = (url: string, ms: number) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: text, signal: AbortSignal.timeout(ms) });
  const pass = (r: Response) => new Response(r.body, { status: r.status, headers: { "Content-Type": "application/json" } });
  const url = rpcUrlFor(network), backup = PUBLIC_RPC[network];
  if (methods.length === 1 && methods[0] === "sendTransaction") return sendSigned(() => ask(url, 30_000));
  if (url === backup || methods.includes("sendTransaction")) return pass(await ask(url, 30_000));

  let first: Response | null = null;
  let failure: unknown;
  // Scans of a whole program are slow by nature; any other read has answered long before.
  try { first = await ask(url, methods.includes("getProgramAccounts") ? 30_000 : 15_000); } catch (e) { failure = e; }
  if (first && !endpointDown(first.status)) return pass(first);
  const second = await ask(backup, 15_000).catch(() => null);
  if (second?.ok) { void first?.body?.cancel().catch(() => {}); return pass(second); }
  void second?.body?.cancel().catch(() => {});
  if (first) return pass(first);
  throw failure;
}
