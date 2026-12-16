import "server-only";
import { rpcUrlFor, type NetworkId } from "@/lib/env";
import { markHealth } from "@/lib/market/health";
import { ApiError } from "./api";

/**
 * Minimal JSON-RPC client for server-side reads, with retries, failover and a circuit breaker.
 *
 * - Reads: up to 2 attempts per endpoint (exponential backoff with jitter) on network errors, timeouts, HTTP 429 and
 *   5xx; then the next endpoint. Endpoints: the configured one (`primary`: SOLANA_RPC_* or Helius) and the public
 *   Solana endpoint for the same network (`public`). Reads are public chain data, so the public endpoint is safe.
 * - Writes (`sendTransaction`, `requestAirdrop`): exactly one attempt on the configured endpoint. No retry and no
 *   provider switch, so a transaction is never submitted twice by this client, and confirmation is always checked
 *   on chain by the caller (signature status), never inferred from the send response alone.
 * - A JSON-RPC error (the node answered) is not retried: it is the answer.
 * - Circuit breaker: after 5 failures in a row an endpoint is skipped for 30 s (unless every endpoint is open).
 * - `rpcStats()` exposes per-endpoint counters and latency with labels only; URLs (which may hold an API key) never
 *   leave this module.
 */
export const PUBLIC_RPC: Record<NetworkId, string> = { devnet: "https://api.devnet.solana.com", mainnet: "https://api.mainnet-beta.solana.com" };
const WRITE_METHODS = new Set(["sendTransaction", "requestAirdrop"]);
const ATTEMPTS_PER_ENDPOINT = 2;
const BREAK_AFTER = 5;
const OPEN_MS = 30_000;
const READ_TIMEOUT_MS = 10_000;
const WRITE_TIMEOUT_MS = 20_000;

type Label = "primary" | "public";
type Stat = { ok: number; fail: number; consecutiveFails: number; openUntil: number; avgLatencyMs: number | null; lastError: string | null; lastAt: number | null };
const stats = new Map<string, Stat>();
const stat = (network: NetworkId, label: Label) => {
  const k = `${network}:${label}`;
  let s = stats.get(k);
  if (!s) stats.set(k, (s = { ok: 0, fail: 0, consecutiveFails: 0, openUntil: 0, avgLatencyMs: null, lastError: null, lastAt: null }));
  return s;
};

let sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Test hook: replace the backoff sleep. */
export function __setRpcSleep(fn: (ms: number) => Promise<void>) { sleep = fn; }
export function __resetRpcStats() { stats.clear(); }

/** Backoff before retry n (1-based): 250 ms, 750 ms, ... each ±50 % jitter so many instances do not retry in step. */
export const backoffMs = (n: number, rand = Math.random) => Math.round(250 * 3 ** (n - 1) * (0.5 + rand()));

export function rpcEndpoints(network: NetworkId): { label: Label; url: string }[] {
  const primary = rpcUrlFor(network);
  return primary === PUBLIC_RPC[network] ? [{ label: "public", url: primary }] : [{ label: "primary", url: primary }, { label: "public", url: PUBLIC_RPC[network] }];
}

type Failure = { kind: "unavailable" | "rate_limited"; message: string };
let id = 0;

async function attempt<T>(url: string, method: string, params: unknown[], timeoutMs: number): Promise<{ result: T } | { rpcError: string } | { failure: Failure }> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
      // Never follow a redirect to another host. Cloudflare Workers reject the "error" redirect mode (TypeError
      // "Invalid redirect value" unless the fetch_redirect_error flag is set), so take it by hand instead.
      redirect: "manual",
    });
  } catch (e) {
    return { failure: { kind: "unavailable", message: (e as Error).name === "TimeoutError" ? "timed out" : "unreachable" } };
  }
  if (res.status >= 300 && res.status < 400) return { failure: { kind: "unavailable", message: `redirected (HTTP ${res.status})` } };
  if (res.status === 429) return { failure: { kind: "rate_limited", message: "rate limited" } };
  // A gateway error page (HTML, 5xx) or a cut-off body is an RPC outage, not an unexpected server error.
  let body: { result?: T; error?: { code: number; message: string } };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    return { failure: { kind: "unavailable", message: `returned an invalid response (HTTP ${res.status})` } };
  }
  if (!res.ok && !body.error) return { failure: { kind: "unavailable", message: `returned HTTP ${res.status}` } };
  if (body.error) return { rpcError: body.error.message };
  return { result: body.result as T };
}

export async function rpc<T>(network: NetworkId, method: string, params: unknown[] = []): Promise<T> {
  const write = WRITE_METHODS.has(method);
  const all = rpcEndpoints(network);
  const now = Date.now();
  const closed = all.filter((e) => stat(network, e.label).openUntil <= now);
  const order = write ? all.slice(0, 1) : closed.length ? closed : all;
  const tries = write ? 1 : ATTEMPTS_PER_ENDPOINT;
  let last: Failure = { kind: "unavailable", message: "unreachable" };
  let retry = 0;

  for (const ep of order) {
    const s = stat(network, ep.label);
    for (let i = 0; i < tries; i++) {
      if (retry > 0) await sleep(backoffMs(retry));
      retry++;
      const t0 = Date.now();
      const r = await attempt<T>(ep.url, method, params, write ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS);
      const ms = Date.now() - t0;
      s.lastAt = Date.now();
      if ("failure" in r) {
        last = r.failure;
        s.fail++; s.consecutiveFails++; s.lastError = r.failure.message;
        if (s.consecutiveFails >= BREAK_AFTER) s.openUntil = Date.now() + OPEN_MS;
        continue;
      }
      s.ok++; s.consecutiveFails = 0; s.openUntil = 0;
      s.avgLatencyMs = s.avgLatencyMs === null ? ms : Math.round(s.avgLatencyMs * 0.8 + ms * 0.2);
      markHealth("solana-rpc", true, null);
      if ("rpcError" in r) throw new ApiError(502, "RPC_ERROR", r.rpcError);
      return r.result;
    }
  }

  markHealth("solana-rpc", false, last.message);
  if (last.kind === "rate_limited") {
    throw new ApiError(502, "RPC_RATE_LIMITED", "Solana RPC rate limit reached. Configure HELIUS_API_KEY or a private RPC for reliable scanning.");
  }
  throw new ApiError(502, "RPC_UNAVAILABLE", `Solana RPC (${network}) ${last.message === "unreachable" ? "is unreachable" : last.message}`);
}

/** Per-endpoint counters for health pages and logs. Labels only, never URLs. */
export function rpcStats() {
  const now = Date.now();
  return [...stats.entries()].map(([k, s]) => {
    const [network, label] = k.split(":");
    return { network, label, ok: s.ok, fail: s.fail, circuitOpen: s.openUntil > now, avgLatencyMs: s.avgLatencyMs, lastError: s.lastError, lastAt: s.lastAt ? new Date(s.lastAt).toISOString() : null };
  });
}
