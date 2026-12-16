import "server-only";
import { rpcUrlFor, type NetworkId } from "@/lib/env";
import { markHealth } from "@/lib/market/health";
import { ApiError } from "./api";

let id = 0;
/** Minimal JSON-RPC client for server-side reads. */
export async function rpc<T>(network: NetworkId, method: string, params: unknown[] = []): Promise<T> {
  let res: Response;
  try {
    res = await fetch(rpcUrlFor(network), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    markHealth("solana-rpc", false, (e as Error).message);
    throw new ApiError(502, "RPC_UNAVAILABLE", `Solana RPC (${network}) is unreachable`);
  }
  if (res.status === 429) {
    markHealth("solana-rpc", false, "rate limited");
    throw new ApiError(502, "RPC_RATE_LIMITED", "Solana RPC rate limit reached. Configure HELIUS_API_KEY or a private RPC for reliable scanning.");
  }
  // A gateway error page (HTML, 5xx) or a cut-off body is an RPC outage (502), not an unexpected server error (500).
  let body: { result?: T; error?: { code: number; message: string } };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    markHealth("solana-rpc", false, `HTTP ${res.status}: not JSON`);
    throw new ApiError(502, "RPC_UNAVAILABLE", `Solana RPC (${network}) returned an invalid response (HTTP ${res.status})`);
  }
  if (!res.ok && !body.error) {
    markHealth("solana-rpc", false, `HTTP ${res.status}`);
    throw new ApiError(502, "RPC_UNAVAILABLE", `Solana RPC (${network}) returned HTTP ${res.status}`);
  }
  if (body.error) {
    markHealth("solana-rpc", true, null);
    throw new ApiError(502, "RPC_ERROR", body.error.message);
  }
  markHealth("solana-rpc", true, null);
  return body.result as T;
}
