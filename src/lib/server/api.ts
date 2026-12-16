import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { serverEnv } from "@/lib/env";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export const Errors = {
  unauthorized: () => new ApiError(401, "UNAUTHORIZED", "Sign in required"),
  forbidden: (msg = "You do not have permission to perform this action") => new ApiError(403, "FORBIDDEN", msg),
  notFound: (what = "Resource") => new ApiError(404, "NOT_FOUND", `${what} not found`, { resource: what }),
  badRequest: (msg: string, details?: unknown) => new ApiError(400, "BAD_REQUEST", msg, details),
  conflict: (msg: string) => new ApiError(409, "CONFLICT", msg),
  rateLimited: (retryAfter: number) => new ApiError(429, "RATE_LIMITED", `Too many requests. Retry in ${retryAfter}s`, { retryAfter }),
  unavailable: (msg: string) => new ApiError(503, "FEATURE_UNAVAILABLE", msg),
  upstream: (msg: string) => new ApiError(502, "UPSTREAM_ERROR", msg),
};

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data }, init);
}

/** A 429 carries the standard Retry-After header (seconds) as well as the value in the body. */
function retryAfterHeader(err: ApiError): Record<string, string> | undefined {
  const s = err.status === 429 ? (err.details as { retryAfter?: number } | undefined)?.retryAfter : undefined;
  return typeof s === "number" && s > 0 ? { "Retry-After": String(Math.ceil(s)) } : undefined;
}

/** One JSON line per event, so a log drain can filter by level, request id or path. Never pass secrets in `fields`. */
export function logEvent(level: "info" | "warn" | "error", msg: string, fields: Record<string, unknown> = {}) {
  const line = JSON.stringify({ level, msg, time: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line); else if (level === "warn") console.warn(line); else console.log(line);
}

export function fail(err: unknown, path?: string, requestId?: string) {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { ok: false, error: { code: err.code, message: err.message, details: err.details } },
      { status: err.status, headers: retryAfterHeader(err) },
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      { ok: false, error: { code: "VALIDATION_ERROR", message: "Invalid input", details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } },
      { status: 400 },
    );
  }
  const e = err instanceof Error ? err : new Error(String(err));
  logEvent("error", "unhandled error", { requestId, path, error: e.message.slice(0, 500), stack: e.stack?.split("\n").slice(0, 6).join("\n") });
  void import("./errors").then((m) => m.recordError({ source: "server", message: e.message, stack: e.stack, path })).catch(() => {});
  // The request id lets a user's report be matched to the log line without exposing any internals.
  return NextResponse.json({ ok: false, error: { code: "INTERNAL", message: "Unexpected server error", requestId } }, { status: 500 });
}

type Handler<C> = (req: NextRequest, ctx: C) => Promise<Response>;

/** Wraps a route handler with error mapping and, for mutations, an Origin (CSRF) check. */
export function route<C = { params: Promise<Record<string, string>> }>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) assertSameOrigin(req);
      return await handler(req, ctx);
    } catch (err) {
      return fail(err, req.nextUrl?.pathname, req.headers?.get?.("x-request-id") ?? undefined);
    }
  };
}

export function assertSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) {
    // Non-browser clients (no Origin) must not carry a cookie session; the session layer
    // still requires a cookie, so cross-site form posts without Origin are rejected below.
    if (req.headers.get("sec-fetch-site") === "cross-site") throw Errors.forbidden("Cross-site request blocked");
    return;
  }
  const allowed = new Set([new URL(serverEnv().appUrl).origin, req.nextUrl.origin]);
  if (!allowed.has(origin)) throw Errors.forbidden("Cross-origin request blocked");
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
