/**
 * Work the Cloudflare Worker entry (worker.ts) does before handing a request to the Next.js app.
 *
 * Why: on the Workers Free plan each request may use 10 ms of CPU. The Next.js pipeline alone (OpenNext adapter,
 * middleware, router) costs most of that before a route runs, so routes that need none of it are answered here.
 * Measured locally in workerd: running the middleware for API requests cost ~3 ms each, and the RPC proxy is the
 * browser's most frequent call (balances, blockhashes, confirmations). See docs/BUG_TRACKER.md (BUG-002).
 *
 * Everything here is framework-free and database-free on purpose: importing app modules that reach Prisma would
 * put a second copy of them in the Worker bundle.
 *
 * - `apiPrelude`: for /api/* only. Rejects a malformed percent-escape with the same 400 the middleware used to send
 *   (Next's router would throw a 500), and sets a well-formed x-request-id on the request (kept from the client when
 *   valid). The middleware no longer runs for /api (see src/middleware.ts); routes echo the id (route() in api.ts).
 * - `fastRpc`: POST /api/rpc/devnet with the same checks as the Next.js route (same origin, allow-list, body and batch
 *   limits, per-IP budget). Calls that carry `sendTransaction` or `getProgramAccounts` are handed to the Next.js route,
 *   because their budgets are shared across instances in the database. Mainnet always goes to the Next.js route, so
 *   the Mainnet switch is enforced in one place.
 */
import { ApiError, Errors, apiErrorBody, retryAfterHeader } from "./api-errors";
import { checkSameOrigin } from "./origin";
import { rateLimit } from "./rate-limit-memory";
import { RPC_LIMITS, forwardRpc, rpcMethods } from "./rpc-proxy";
import { REQUEST_ID_HEADER, requestIdFor } from "@/lib/request-id";
import { securityHeaders } from "@/lib/security-headers";

export type FastResult =
  /** Answer the client with this response. */
  | { response: Response }
  /** Hand this request (possibly rebuilt) to the Next.js app. */
  | { request: Request };

function malformedPath(pathname: string) {
  try { decodeURIComponent(pathname); return false; } catch { return true; }
}

/** Copies the request with one header changed. The body is passed on unread. */
function withHeader(request: Request, name: string, value: string): Request {
  const headers = new Headers(request.headers);
  headers.set(name, value);
  return new Request(request, { headers });
}

export function apiPrelude(request: Request, pathname: string): FastResult & { requestId?: string } {
  if (malformedPath(pathname)) {
    return { response: addSecurityHeaders(Response.json({ ok: false, error: { code: "BAD_REQUEST", message: "Invalid path" } }, { status: 400 })) };
  }
  const given = request.headers.get(REQUEST_ID_HEADER);
  const requestId = requestIdFor(given);
  return { request: given === requestId ? request : withHeader(request, REQUEST_ID_HEADER, requestId), requestId };
}

/** The headers Next.js adds to every response (next.config.ts), so fast answers look the same to the browser. */
let secHeaders: [string, string][] | undefined;
export function addSecurityHeaders(res: Response): Response {
  secHeaders ??= securityHeaders(process.env.NODE_ENV === "production").map((h) => [h.key, h.value]);
  for (const [k, v] of secHeaders) if (!res.headers.has(k)) res.headers.set(k, v);
  return res;
}

function errorResponse(err: unknown, requestId: string): Response {
  if (err instanceof ApiError) {
    return Response.json(apiErrorBody(err), { status: err.status, headers: { ...retryAfterHeader(err), [REQUEST_ID_HEADER]: requestId } });
  }
  const e = err instanceof Error ? err : new Error(String(err));
  console.error(JSON.stringify({ level: "error", msg: "unhandled error", time: new Date().toISOString(), requestId, path: "/api/rpc/devnet", error: e.message.slice(0, 500) }));
  return Response.json({ ok: false, error: { code: "INTERNAL", message: "Unexpected server error", requestId } }, { status: 500, headers: { [REQUEST_ID_HEADER]: requestId } });
}

function clientIp(request: Request) {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

/** `appUrl`: the configured site URL (APP_URL), used by the same-origin check. */
export async function fastRpc(request: Request, url: URL, appUrl: string, requestId: string): Promise<FastResult> {
  try {
    checkSameOrigin(request.headers, url.origin, appUrl);
    const ip = clientIp(request);
    const all = rateLimit(`${RPC_LIMITS.all.prefix}:${ip}`, RPC_LIMITS.all.limit, RPC_LIMITS.all.windowMs);
    if (!all.allowed) throw Errors.rateLimited(all.retryAfter);
    const text = await request.text();
    const methods = rpcMethods(text);
    if (methods.some((m) => m === "sendTransaction" || m === "getProgramAccounts")) {
      // Shared (database) budgets: let the Next.js route handle it. The body was read, so pass a copy.
      return { request: new Request(request.url, { method: "POST", headers: request.headers, body: text }) };
    }
    const res = await forwardRpc("devnet", text);
    res.headers.set(REQUEST_ID_HEADER, requestId);
    return { response: addSecurityHeaders(res) };
  } catch (e) {
    return { response: addSecurityHeaders(errorResponse(e, requestId)) };
  }
}
