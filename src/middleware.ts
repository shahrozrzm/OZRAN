// Edge middleware (locale routing). Kept as middleware.ts rather than Next 16 proxy.ts because proxy.ts runs on
// the Node runtime, which the Cloudflare Workers adapter does not support reliably.
import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { REQUEST_ID_HEADER, requestIdFor } from "./lib/request-id";
import { REFERRAL_COOKIE, REFERRAL_COOKIE_DAYS, parseReferralCode } from "./lib/referral-code";

const intl = createMiddleware(routing);

/** A malformed percent-escape ("%E0%A4%A") makes Next's router throw a 500 before any route runs. */
function malformedPath(pathname: string) {
  try { decodeURIComponent(pathname); return false; } catch { return true; }
}

export default function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (malformedPath(pathname)) {
    return pathname.startsWith("/api/")
      ? NextResponse.json({ ok: false, error: { code: "BAD_REQUEST", message: "Invalid path" } }, { status: 400 })
      : new NextResponse("Bad Request", { status: 400 });
  }
  if (pathname.startsWith("/api/") || pathname === "/api") {
    const id = requestIdFor(req.headers.get(REQUEST_ID_HEADER));
    const headers = new Headers(req.headers);
    headers.set(REQUEST_ID_HEADER, id);
    const res = NextResponse.next({ request: { headers } });
    res.headers.set(REQUEST_ID_HEADER, id);
    return res;
  }
  const res = intl(req);
  // ?ref=CODE on any page: remember it for sign-up (first-party, 30 days). Tracking only; nothing is paid for it.
  const ref = parseReferralCode(req.nextUrl.searchParams.get("ref"));
  if (ref && !req.cookies.get(REFERRAL_COOKIE)) {
    res.cookies.set(REFERRAL_COOKIE, ref, { maxAge: REFERRAL_COOKIE_DAYS * 86_400, httpOnly: true, sameSite: "lax", secure: req.nextUrl.protocol === "https:", path: "/" });
  }
  return res;
}

export const config = {
  // Pages for locale routing; API routes for the malformed-path check and the request id
  matcher: ["/api/(.*)", "/((?!api|_next|_vercel|.*\\..*).*)"],
};
