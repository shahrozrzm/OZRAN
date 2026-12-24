import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { serverEnv } from "@/lib/env";
import { ApiError, Errors, apiErrorBody, retryAfterHeader } from "./api-errors";
import { checkSameOrigin } from "./origin";
import { databaseUnavailable } from "./db-unavailable";
import { databaseRefusal } from "./db-errors";
import { requestIdFor, REQUEST_ID_HEADER } from "@/lib/request-id";

export { ApiError, Errors } from "./api-errors";

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data }, init);
}

/** One JSON line per event, so a log drain can filter by level, request id or path. Never pass secrets in `fields`. */
export function logEvent(level: "info" | "warn" | "error", msg: string, fields: Record<string, unknown> = {}) {
  const line = JSON.stringify({ level, msg, time: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line); else if (level === "warn") console.warn(line); else console.log(line);
}

export function fail(err: unknown, path?: string, requestId?: string) {
  if (err instanceof ApiError) {
    return NextResponse.json(apiErrorBody(err), { status: err.status, headers: retryAfterHeader(err) });
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      { ok: false, error: { code: "VALIDATION_ERROR", message: "Invalid input", details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } },
      { status: 400 },
    );
  }
  const down = databaseUnavailable(err);
  if (down) {
    // Not recorded in the error table: that table is in the same database.
    logEvent("error", "database unavailable", { requestId, path, reason: down });
    return NextResponse.json(apiErrorBody(Errors.database()), { status: 503, headers: { "Retry-After": "60" } });
  }
  const refused = databaseRefusal(err);
  if (refused) {
    logEvent("warn", "database refused the request", { requestId, path, code: refused.code });
    return NextResponse.json(apiErrorBody(refused), { status: refused.status });
  }
  const e = err instanceof Error ? err : new Error(String(err));
  logEvent("error", "unhandled error", { requestId, path, error: e.message.slice(0, 500), stack: e.stack?.split("\n").slice(0, 6).join("\n") });
  void import("./errors").then((m) => m.recordError({ source: "server", message: e.message, stack: e.stack, path })).catch(() => {});
  // The request id lets a user's report be matched to the log line without exposing any internals.
  return NextResponse.json({ ok: false, error: { code: "INTERNAL", message: "Unexpected server error", requestId } }, { status: 500 });
}

type Handler<C> = (req: NextRequest, ctx: C) => Promise<Response>;

/**
 * Echoes the request id on a response (no-op if it already has one). On Cloudflare the Worker entry sets it for every
 * /api request before the app runs; this keeps the same contract on Node, where API routes skip the middleware.
 */
export function withRequestId<R extends Response>(res: R, requestId: string): R {
  if (!res.headers.has(REQUEST_ID_HEADER)) {
    try { res.headers.set(REQUEST_ID_HEADER, requestId); } catch { /* immutable headers (an upstream response passed through) */ }
  }
  return res;
}

/** Wraps a route handler with error mapping, the request id and, for mutations, an Origin (CSRF) check. */
export function route<C = { params: Promise<Record<string, string>> }>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    const requestId = requestIdFor(req.headers?.get?.(REQUEST_ID_HEADER));
    let res: Response;
    try {
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) assertSameOrigin(req);
      res = await handler(req, ctx);
    } catch (err) {
      res = fail(err, req.nextUrl?.pathname, requestId);
    }
    return withRequestId(res, requestId);
  };
}

export function assertSameOrigin(req: NextRequest) {
  checkSameOrigin(req.headers, () => req.nextUrl.origin, serverEnv().appUrl);
}

export async function parseJson<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw Errors.badRequest("Body must be valid JSON");
  }
  return schema.parse(body);
}

export function parseQuery<T>(req: NextRequest, schema: ZodType<T>): T {
  return schema.parse(Object.fromEntries(req.nextUrl.searchParams.entries()));
}

export function clientIp(req: Request) {
  return (
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-real-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

/** JSON.stringify replacement for BigInt / Decimal values. */
export function serialize<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_k, v) => {
      if (typeof v === "bigint") return v.toString();
      if (v && typeof v === "object" && typeof (v as { toFixed?: unknown }).toFixed === "function" && "d" in v && "e" in v) {
        return (v as { toFixed: () => string }).toFixed();
      }
      return v;
    }),
  );
}

/** A route segment, URL-decoded; malformed escapes ("%E0%A4%A") are a 400, not a 500. */
export function decodeSegment(raw: string) {
  try { return decodeURIComponent(raw); } catch { throw Errors.badRequest("Invalid path"); }
}
