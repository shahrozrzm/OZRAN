/**
 * API error type and the standard error constructors. Framework-free (no Next.js, no database) so the Worker's
 * fast routes (src/lib/server/edge-fast.ts) can use them without pulling the app into the Worker entry a second time.
 * Re-exported by src/lib/server/api.ts, which is what routes import.
 */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export const Errors = {
  unauthorized: () => new ApiError(401, "UNAUTHORIZED", "Sign in required"),
  forbidden: (msg = "You do not have permission to perform this action") => new ApiError(403, "FORBIDDEN", msg),
  signInAgain: () => new ApiError(403, "SIGN_IN_AGAIN", "For safety, administrative changes need a sign-in from the last 12 hours. Sign out, sign in again and retry."),
  secondFactor: () => new ApiError(403, "SECOND_FACTOR_REQUIRED", "Enter the code from your authenticator app to use the admin area."),
  wrongCode: () => new ApiError(400, "WRONG_CODE", "This code is wrong or was already used. Wait for the next one and try again."),
  notFound: (what = "Resource") => new ApiError(404, "NOT_FOUND", `${what} not found`, { resource: what }),
  badRequest: (msg: string, details?: unknown) => new ApiError(400, "BAD_REQUEST", msg, details),
  conflict: (msg: string) => new ApiError(409, "CONFLICT", msg),
  rateLimited: (retryAfter: number) => new ApiError(429, "RATE_LIMITED", `Too many requests. Retry in ${retryAfter}s`, { retryAfter }),
  unavailable: (msg: string) => new ApiError(503, "FEATURE_UNAVAILABLE", msg),
  database: () => new ApiError(503, "DATABASE_UNAVAILABLE", "Accounts and saved data are temporarily unavailable. Market data and public pages still work."),
  upstream: (msg: string) => new ApiError(502, "UPSTREAM_ERROR", msg),
};

/** A 429 carries the standard Retry-After header (seconds) as well as the value in the body. */
export function retryAfterHeader(err: ApiError): Record<string, string> | undefined {
  const s = err.status === 429 ? (err.details as { retryAfter?: number } | undefined)?.retryAfter : undefined;
  return typeof s === "number" && s > 0 ? { "Retry-After": String(Math.ceil(s)) } : undefined;
}

/** The JSON body every API error uses: `{ ok: false, error: { code, message, details } }`. */
export function apiErrorBody(err: ApiError) {
  return { ok: false as const, error: { code: err.code, message: err.message, details: err.details } };
}
