import { NextResponse, type NextRequest } from "next/server";
import { clientIp, withRequestId } from "@/lib/server/api";
import { isWorkerWarmup, requestIdFor, REQUEST_ID_HEADER, workerWarmupResult } from "@/lib/request-id";
import { db, onCloudflare } from "@/lib/server/db";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { publicEnv } from "@/lib/env";
import { rpcStats } from "@/lib/server/rpc";

export const dynamic = "force-dynamic";

/**
 * Health for load balancers and uptime monitors.
 * - GET /api/health          liveness: the worker answers. No external calls, never 5xx while the code runs.
 * - GET /api/health?ready=1  readiness: also runs `select 1` on the database (3 s budget); 503 when it fails.
 * `checks.rpc` is this instance's in-memory RPC counters (no RPC call is made; labels only, never URLs).
 * Detailed dependency checks (RPC, storage, providers) are on /api/status. Nothing here reveals configuration
 * beyond the public build id and whether Mainnet is switched on (which the site already shows).
 * `warmup` (Workers only) is how many of this isolate's startup warm-up requests succeeded, e.g. "5/5" (BUG-002).
 */
export async function GET(req: NextRequest) {
  // worker.ts runs this once while the Worker starts, to load Next.js outside request time; it also loads Prisma's
  // query compiler and schema ($connect opens no connection: the adapter connects on a request's first query).
  // Global scope allows no I/O or streams, so the answer has no body. Only inside the startup window (see request-id.ts).
  if (isWorkerWarmup(req)) {
    if (onCloudflare) await db.$connect().catch(() => {});
    return new Response(null, { status: 204 });
  }
  const requestId = requestIdFor(req.headers.get(REQUEST_ID_HEADER));
  return withRequestId(await health(req, requestId), requestId);
}

async function health(req: NextRequest, requestId: string) {
  const base = { service: "ozran-web", build: process.env.NEXT_PUBLIC_BUILD_SHA?.slice(0, 12) || "dev", mainnetEnabled: publicEnv.mainnetEnabled, warmup: workerWarmupResult(), time: new Date().toISOString(), requestId };
  const headers = { "cache-control": "no-store" };
  if (!req.nextUrl.searchParams.has("ready")) return NextResponse.json({ ok: true, status: "live", ...base }, { headers });

  try {
    await enforceRateLimit(`health:${clientIp(req)}`, 60, 60_000);
  } catch {
    return NextResponse.json({ ok: false, status: "rate_limited", ...base }, { status: 429, headers: { ...headers, "retry-after": "60" } });
  }
  const t0 = performance.now();
  try {
    await Promise.race([db.$queryRaw`select 1`, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000))]);
    return NextResponse.json({ ok: true, status: "ready", checks: { database: { ok: true, latencyMs: Math.round(performance.now() - t0) }, rpc: rpcStats() }, ...base }, { headers });
  } catch (e) {
    return NextResponse.json({ ok: false, status: "not_ready", checks: { database: { ok: false, error: (e as Error).message === "timeout" ? "timeout" : "unreachable" } }, ...base }, { status: 503, headers });
  }
}
