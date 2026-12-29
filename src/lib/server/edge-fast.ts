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
 * - `fastHealth`: GET /api/health without `ready` (liveness), the same JSON as the Next.js route. Liveness means "the
 *   Worker answers", which this proves; readiness (`?ready=1`, a database check) and HEAD still go to the route, and the
 *   deploy smoke test also calls /api/status, which runs the app. An external uptime pinger (BUG-020) would otherwise
 *   pay the Next.js pipeline (p50 9 ms, near the Free plan's 10 ms) on every ping.
 * - `fastRpc`: POST /api/rpc/devnet with the same checks as the Next.js route (same origin, allow-list, body and batch
 *   limits, per-IP budget). Calls that carry `sendTransaction` or `getProgramAccounts` are handed to the Next.js route,
 *   because their budgets are shared across instances in the database. Mainnet always goes to the Next.js route, so
 *   the Mainnet switch is enforced in one place.
 */
import { ApiError, Errors, apiErrorBody, retryAfterHeader } from "./api-errors";
import { checkSameOrigin } from "./origin";
import { ipKey } from "./client-ip";
import { readBody } from "./read-body";
import { rateLimit } from "./rate-limit-memory";
import { RPC_LIMITS, RPC_MAX_BODY, forwardRpc, rpcMethods } from "./rpc-proxy";
import { REQUEST_ID_HEADER, requestIdFor } from "@/lib/request-id";
import { securityHeaders } from "@/lib/security-headers";

export type FastResult =
  /** Answer the client with this response. */
  | { response: Response }
  /** Hand this request (possibly rebuilt) to the Next.js app. */
  | { request: Request };

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
/**
 * A visit without encryption is sent to the same address with it, before anything is answered: the HSTS header only
 * counts once a browser has seen it over https. 308 keeps the method. A Worker run on a developer's machine is left alone.
 */
export function httpsOnly(url: URL): Response | null {
  if (url.protocol !== "http:" || LOCAL_HOSTS.includes(url.hostname)) return null;
  const to = new URL(url);
  to.protocol = "https:";
  return new Response(null, { status: 308, headers: { location: to.href, "cache-control": "no-store" } });
}

function malformedPath(pathname: string) {
  try { decodeURIComponent(pathname); return false; } catch { return true; }
}

/** Copies the request with one header changed. The body is passed on unread. */
function withHeader(request: Request, name: string, value: string): Request {
  const headers = new Headers(request.headers);
  headers.set(name, value);
  return new Request(request, { headers });
}

export const API_BUDGET = { limit: 1500, windowMs: 60_000 } as const;

export function apiPrelude(request: Request, pathname: string): FastResult & { requestId?: string } {
  if (malformedPath(pathname)) {
    return { response: addSecurityHeaders(Response.json({ ok: false, error: { code: "BAD_REQUEST", message: "Invalid path" } }, { status: 400 })) };
  }
  const given = request.headers.get(REQUEST_ID_HEADER);
  const requestId = requestIdFor(given);
  // One address against one instance: far above what a page or an office does, and refused without running the app.
  const all = rateLimit(`api-all:${ipKey(request)}`, API_BUDGET.limit, API_BUDGET.windowMs);
  if (!all.allowed) return { response: addSecurityHeaders(errorResponse(Errors.rateLimited(all.retryAfter), requestId)) };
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

/**
 * Public build facts for the /api/health fast path, written at build time by scripts/cf-pages-fastpath.mjs from the
 * same environment Next.js inlines into the route (NEXT_PUBLIC_BUILD_SHA, NEXT_PUBLIC_ENABLE_MAINNET).
 */
export type BuildInfo = { build: string; mainnetEnabled: boolean };

/** The liveness answer of src/app/api/health/route.ts, or null when the request is anything else. */
export function fastHealth(request: Request, url: URL, requestId: string, info: BuildInfo | undefined): Response | null {
  if (request.method !== "GET" || url.pathname !== "/api/health" || url.searchParams.has("ready")) return null;
  if (!info || typeof info.build !== "string" || typeof info.mainnetEnabled !== "boolean") return null;
  const body = { ok: true, status: "live", service: "ozran-web", build: info.build, mainnetEnabled: info.mainnetEnabled, time: new Date().toISOString(), requestId };
  return addSecurityHeaders(Response.json(body, { headers: { "cache-control": "no-store", [REQUEST_ID_HEADER]: requestId } }));
}

/** `appUrl`: the configured site URL (APP_URL), used by the same-origin check. */
export async function fastRpc(request: Request, url: URL, appUrl: string, requestId: string): Promise<FastResult> {
  try {
    checkSameOrigin(request.headers, () => url.origin, appUrl);
    const ip = ipKey(request);
    const all = rateLimit(`${RPC_LIMITS.all.prefix}:${ip}`, RPC_LIMITS.all.limit, RPC_LIMITS.all.windowMs);
    if (!all.allowed) throw Errors.rateLimited(all.retryAfter);
    const text = await readBody(request, RPC_MAX_BODY);
    const methods = rpcMethods(text);
    if (methods.some((m) => m === "sendTransaction" || m === "getProgramAccounts")) {
      // Shared (database) budgets: let the Next.js route handle it. The body was read, so pass a copy.
      return { request: new Request(request.url, { method: "POST", headers: request.headers, body: text }) };
    }
    const res = await forwardRpc("devnet", text, methods);
    res.headers.set(REQUEST_ID_HEADER, requestId);
    return { response: addSecurityHeaders(res) };
  } catch (e) {
    return { response: addSecurityHeaders(errorResponse(e, requestId)) };
  }
}

/** One prerendered page, as written by scripts/cf-pages-fastpath.mjs. */
export type PageEntry = { a: string; e: string; l: string; r: string; h: Record<string, string> };
type Assets = { fetch(request: Request): Promise<Response> };

/** Mirrors src/i18n/routing.ts (locale order is the order next-intl lists the alternates in). */
const LOCALES = ["en", "zh", "es", "ar", "fa", "ru", "fr"];
const DEFAULT_LOCALE = "en";
const LOCALE_COOKIE = "NEXT_LOCALE";
const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
/**
 * What browsers get for pages. OpenNext's own value ("stale-while-revalidate" for 30 days) lets Chrome's service worker
 * answer with the page of an earlier release, whose script and style files no longer exist (BUG-029).
 */
export const PAGE_CACHE_CONTROL = "public, max-age=0, must-revalidate";

/**
 * Build files (/_next/static) are answered by the static asset server before the Worker runs. One that reaches the Worker
 * does not exist: usually an old page asks for the files of an earlier release, a few dozen at once (BUG-041). Answered
 * here, without running the app for each of them.
 */
export function missingBuildFile(pathname: string): Response | null {
  if (!pathname.startsWith("/_next/static/")) return null;
  return notFound();
}

const notFound = () => addSecurityHeaders(new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } }));

/**
 * Programs that look for forgotten secrets ask for ".env", ".git/config", "phpinfo.php" and the like, hundreds in a few
 * seconds. The site has nothing under such names. Running the app for each of them used up the CPU limit of the free
 * plan (BUG-141), so they are answered here. "/.well-known/…" is a standard address and goes on to the app.
 */
export function probePath(pathname: string): Response | null {
  const path = pathname.toLowerCase();
  if (path.startsWith("/.well-known/")) return null;
  return /\/(\.|%2e)|\.php(?:[/.~]|$)/.test(path) ? notFound() : null;
}

/** Gives a page answered by the app the same rule. Other answers stay as they are. */
export function freshPage(res: Response): Response {
  if (!res.headers.get("cache-control")?.includes("stale-while-revalidate")) return res;
  try {
    res.headers.set("cache-control", PAGE_CACHE_CONTROL);
    return res;
  } catch {
    // Immutable headers: copy the response (the body is streamed, not read).
    const copy = new Response(res.body, res);
    copy.headers.set("cache-control", PAGE_CACHE_CONTROL);
    return copy;
  }
}
const VARY = "RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Router-Segment-Prefetch, Next-Url";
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
 * - English URLs (no prefix) unless the visitor's locale cookie is already "en", or there is neither a cookie nor an
 *   Accept-Language to choose another language by (search engines): otherwise the middleware may redirect;
 * - pages that are not prerendered, or a missing asset.
 */
export async function fastPage(request: Request, url: URL, pages: Record<string, PageEntry>, assets: Assets): Promise<Response | null> {
  if (request.method !== "GET" || url.search) return null;
  const page = pages[url.pathname];
  if (!page) return null;
  for (const h of NEXT_ROUTER_HEADERS) if (request.headers.has(h)) return null;
  const cookieLocale = cookieValue(request.headers.get("cookie"), LOCALE_COOKIE);
  const noChoice = cookieLocale === undefined && !request.headers.get("accept-language");
  if (page.l === DEFAULT_LOCALE && cookieLocale !== DEFAULT_LOCALE && !noChoice) return null;

  const asset = await assets.fetch(new Request(`${url.origin}/__ozran/pages/${page.a}`));
  if (!asset.ok || !asset.body) return null;
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": PAGE_CACHE_CONTROL,
    etag: `"${page.e}"`,
    link: alternateLinks(url.origin, page.r),
    vary: VARY,
    "x-opennext-cache": "HIT",
  });
  for (const [k, v] of Object.entries(page.h)) headers.set(k, v);
  if (cookieLocale !== page.l) {
    const expires = new Date(Date.now() + LOCALE_COOKIE_MAX_AGE * 1000).toUTCString();
    headers.append("set-cookie", `${LOCALE_COOKIE}=${page.l}; Path=/; Expires=${expires}; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=lax`);
  }
  return addSecurityHeaders(new Response(asset.body, { status: 200, headers }));
}
