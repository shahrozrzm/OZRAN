import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/lib/env";
import { ipKey, assertSameOrigin, fail, Errors, withRequestId } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { RPC_LIMITS, RPC_MAX_BODY, forwardRpc, rpcMethods } from "@/lib/server/rpc-proxy";
import { readBody } from "@/lib/server/read-body";
import { requestIdFor, REQUEST_ID_HEADER } from "@/lib/request-id";

/**
 * JSON-RPC proxy used by the browser. It keeps provider API keys server-side,
 * applies a method allow-list and rate limits. It never signs anything.
 * On Cloudflare most Devnet calls are answered by the Worker's fast path with the same checks
 * (src/lib/server/edge-fast.ts); sends, program scans and Mainnet always come here.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ network: string }> }) {
  const requestId = requestIdFor(req.headers.get(REQUEST_ID_HEADER));
  try {
    assertSameOrigin(req);
    const { network } = await params;
    if (network !== "devnet" && network !== "mainnet") throw Errors.notFound("Network");
    if (network === "mainnet" && !publicEnv.mainnetEnabled) throw Errors.forbidden("Mainnet is disabled on this deployment");
    const ip = ipKey(req);
    await enforceRateLimit(`${RPC_LIMITS.all.prefix}:${ip}`, RPC_LIMITS.all.limit, RPC_LIMITS.all.windowMs);

    const text = await readBody(req, RPC_MAX_BODY);
    const methods = rpcMethods(text);
    for (const method of methods) {
      if (method === "sendTransaction" || method === "getProgramAccounts") {
        const l = RPC_LIMITS[method];
        await enforceRateLimit(`${l.prefix}:${ip}`, l.limit, l.windowMs);
      }
    }
    const res = await forwardRpc(network, text, methods);
    return withRequestId(new NextResponse(res.body, { status: res.status, headers: res.headers }), requestId);
  } catch (e) {
    return withRequestId(fail(e, req.nextUrl?.pathname, requestId), requestId);
  }
}
