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

/** Sends the already-checked body to the network's upstream RPC and streams the answer back. */
export async function forwardRpc(network: NetworkId, text: string): Promise<Response> {
  const upstream = await fetch(rpcUrlFor(network), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: text,
    signal: AbortSignal.timeout(30_000),
  });
  return new Response(upstream.body, { status: upstream.status, headers: { "Content-Type": "application/json" } });
}
