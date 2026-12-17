import { Errors } from "./api-errors";

/**
 * CSRF guard for mutations: a browser request must come from this site. Framework-free; `assertSameOrigin` in
 * src/lib/server/api.ts and the Worker's fast routes both use it.
 * - `requestOrigin` returns the origin of the URL the request was sent to (read only when an Origin header is
 *   present, as before); `appUrl` is the configured site URL.
 */
export function checkSameOrigin(headers: Headers, requestOrigin: () => string, appUrl: string) {
  const origin = headers.get("origin");
  if (!origin) {
    // Non-browser clients (no Origin) must not carry a cookie session; the session layer
    // still requires a cookie, so cross-site form posts without Origin are rejected below.
    if (headers.get("sec-fetch-site") === "cross-site") throw Errors.forbidden("Cross-site request blocked");
    return;
  }
  const allowed = new Set([new URL(appUrl).origin, requestOrigin()]);
  if (!allowed.has(origin)) throw Errors.forbidden("Cross-origin request blocked");
}
