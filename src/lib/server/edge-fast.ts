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
import { SHELL_PARAM, SHELL_PARAM_VALUE, SHELL_RESERVED } from "@/lib/page-shell";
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

/**
 * The headers Next.js adds to every response (next.config.ts), so fast answers look the same to the browser. Always
 * the production set: the app is built with `next build` (production), whatever mode wrangler bundled this file in.
 */
let secHeaders: [string, string][] | undefined;
export function addSecurityHeaders(res: Response): Response {
  secHeaders ??= securityHeaders(true).map((h) => [h.key, h.value]);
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
    checkSameOrigin(request.headers, () => url.origin, appUrl);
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

/**
 * One prerendered page, as written by scripts/cf-pages-fastpath.mjs. A page shell (src/lib/page-shell.ts) has
 * `s: 1` and, in `x`, the static route names beside it that must not be answered from the shell.
 */
export type PageEntry = { a: string; e: string; l: string; r: string; h: Record<string, string>; s?: 1; x?: string[] };
type Assets = { fetch(request: Request): Promise<Response> };

/** Mirrors src/i18n/routing.ts (locale order is the order next-intl lists the alternates in). */
const LOCALES = ["en", "zh", "es", "ar", "fa", "ru"];
const DEFAULT_LOCALE = "en";
const LOCALE_COOKIE = "NEXT_LOCALE";
const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
/** What OpenNext's cache interceptor sends for an SSG page (never revalidated). */
const SSG_CACHE_CONTROL = "s-maxage=31536000, stale-while-revalidate=2592000";
const VARY = "RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Router-Segment-Prefetch, Next-Url";
/** What the app sends for a dynamically rendered page. */
const DYNAMIC_CACHE_CONTROL = "private, no-cache, no-store, max-age=0, must-revalidate";
const DYNAMIC_VARY = "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch";
/** Headers of client-side navigations and prefetches: those want the RSC payload, not the HTML document. */
const NEXT_ROUTER_HEADERS = ["rsc", "next-router-prefetch", "next-router-state-tree", "next-router-segment-prefetch", "next-url"];

function cookieValue(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/** The Link header next-intl's middleware adds: every locale's URL for this page, then x-default (English). */
function alternateLinks(origin: string, rest: string) {
  const href = (l: string) => `${origin}${l === DEFAULT_LOCALE ? rest || "/" : `/${l}${rest}`}`;
  return [...LOCALES.map((l) => `<${href(l)}>; rel="alternate"; hreflang="${l}"`), `<${href(DEFAULT_LOCALE)}>; rel="alternate"; hreflang="x-default"`].join(", ");
}

/**
 * A full page load of a prerendered page, answered from static assets with the response the app would send
 * (OpenNext cache hit + next-intl middleware headers). Returns null to let the app handle the request; that is
 * the case for anything this does not reproduce exactly:
 * - other methods, a query string (e.g. ?ref= sets a cookie in the middleware), client navigations/prefetches;
 * - English URLs (no prefix) unless the visitor's locale cookie is already "en": otherwise the middleware may
 *   redirect by cookie or Accept-Language;
 * - pages that are not prerendered, or a missing asset.
 * Page shells: a path whose last segment is a parameter of a shell page gets the shell's HTML with SHELL_PARAM
 * replaced by that segment, if the segment is a plain value (SHELL_PARAM_VALUE) and not a static route beside it.
 * The page is dynamic in the app, so the response has the app's dynamic-page headers (no-store, no ETag).
 */
export async function fastPage(request: Request, url: URL, pages: Record<string, PageEntry>, assets: Assets): Promise<Response | null> {
  if (request.method !== "GET" || url.search) return null;
  let page: PageEntry | undefined = pages[url.pathname];
  let param: string | undefined;
  if (!page) {
    const cut = url.pathname.lastIndexOf("/");
    const shell = pages[`${url.pathname.slice(0, cut)}/${SHELL_PARAM}`];
    param = url.pathname.slice(cut + 1);
    if (!shell?.s || !SHELL_PARAM_VALUE.test(param) || shell.x?.includes(param)) return null;
    if (SHELL_RESERVED[shell.r.slice(0, -SHELL_PARAM.length)]?.includes(param)) return null;
    page = shell;
  } else if (page.s) return null; // the placeholder URL itself: leave it to the app
  for (const h of NEXT_ROUTER_HEADERS) if (request.headers.has(h)) return null;
  const cookieLocale = cookieValue(request.headers.get("cookie"), LOCALE_COOKIE);
  if (page.l === DEFAULT_LOCALE && cookieLocale !== DEFAULT_LOCALE) return null;

  const asset = await assets.fetch(new Request(`${url.origin}/__ozran/pages/${page.a}`));
  if (!asset.ok || !asset.body) return null;
  const rest = param === undefined ? page.r : page.r.slice(0, -SHELL_PARAM.length) + param;
  if (param !== undefined) {
    const html = (await asset.text()).replaceAll(SHELL_PARAM, param);
    const headers = new Headers({ "content-type": "text/html; charset=utf-8", "cache-control": DYNAMIC_CACHE_CONTROL, link: alternateLinks(url.origin, rest), vary: DYNAMIC_VARY });
    addLocaleCookie(headers, cookieLocale, page.l);
    return addSecurityHeaders(new Response(html, { status: 200, headers }));
  }
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": SSG_CACHE_CONTROL,
    etag: `"${page.e}"`,
    link: alternateLinks(url.origin, page.r),
    vary: VARY,
    "x-opennext-cache": "HIT",
  });
  for (const [k, v] of Object.entries(page.h)) headers.set(k, v);
  addLocaleCookie(headers, cookieLocale, page.l);
  return addSecurityHeaders(new Response(asset.body, { status: 200, headers }));
}

/** The locale cookie next-intl's middleware sets when the visitor's cookie differs from the page's locale. */
function addLocaleCookie(headers: Headers, cookieLocale: string | undefined, locale: string) {
  if (cookieLocale === locale) return;
  const expires = new Date(Date.now() + LOCALE_COOKIE_MAX_AGE * 1000).toUTCString();
  headers.append("set-cookie", `${LOCALE_COOKIE}=${locale}; Path=/; Expires=${expires}; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=lax`);
}
