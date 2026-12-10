import { NextResponse, type NextRequest } from "next/server";
import { rpcUrlFor, publicEnv } from "@/lib/env";
import { clientIp, assertSameOrigin, fail, Errors } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";

/**
 * JSON-RPC proxy used by the browser. It keeps provider API keys server-side,
 * applies a method allow-list and rate limits. It never signs anything.
 */
const ALLOWED = new Set([
  "getAccountInfo", "getBalance", "getBlockHeight", "getEpochInfo", "getFeeForMessage", "getGenesisHash",
  "getHealth", "getLatestBlockhash", "getMinimumBalanceForRentExemption", "getMultipleAccounts",
  "getParsedAccountInfo", "getProgramAccounts", "getRecentPrioritizationFees", "getSignatureStatuses",
  "getSignaturesForAddress", "getSlot", "getTokenAccountBalance", "getTokenAccountsByOwner",
  "getTokenLargestAccounts", "getTokenSupply", "getTransaction", "getVersion", "isBlockhashValid",
  "sendTransaction", "simulateTransaction",
]);
const MAX_BODY = 1_500_000;

export async function POST(req: NextRequest, { params }: { params: Promise<{ network: string }> }) {
  try {
    assertSameOrigin(req);
    const { network } = await params;
    if (network !== "devnet" && network !== "mainnet") throw Errors.notFound("Network");
    if (network === "mainnet" && !publicEnv.mainnetEnabled) throw Errors.forbidden("Mainnet is disabled on this deployment");
    await enforceRateLimit(`rpc:${clientIp(req)}`, 240, 60_000);

    const text = await req.text();
    if (text.length > MAX_BODY) throw Errors.badRequest("Request too large");
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw Errors.badRequest("Invalid JSON-RPC body");
    }
    const calls = Array.isArray(payload) ? payload : [payload];
    if (calls.length > 20) throw Errors.badRequest("Batch too large");
    for (const c of calls) {
      const method = (c as { method?: unknown })?.method;
      if (typeof method !== "string" || !ALLOWED.has(method)) throw Errors.forbidden(`RPC method not allowed: ${String(method)}`);
      if (method === "sendTransaction") await enforceRateLimit(`rpc-send:${clientIp(req)}`, 30, 60_000);
      // Scans whole programs: expensive for the upstream node, so it gets its own, tighter budget.
      if (method === "getProgramAccounts") await enforceRateLimit(`rpc-gpa:${clientIp(req)}`, 40, 60_000);
    }

    const upstream = await fetch(rpcUrlFor(network), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: text,
      signal: AbortSignal.timeout(30_000),
    });
    return new NextResponse(upstream.body, { status: upstream.status, headers: { "Content-Type": "application/json" } });
  } catch (e) {
    return fail(e);
  }
}
