// Edge middleware (locale routing, pages only). Kept as middleware.ts rather than Next 16 proxy.ts because proxy.ts runs on
// the Node runtime, which the Cloudflare Workers adapter does not support reliably.
import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { REFERRAL_COOKIE, REFERRAL_COOKIE_DAYS, parseReferralCode } from "./lib/referral-code";

const intl = createMiddleware(routing);

/** A malformed percent-escape ("%E0%A4%A") makes Next's router throw a 500 before any route runs. */
function malformedPath(pathname: string) {
  try { decodeURIComponent(pathname); return false; } catch { return true; }
}

export default function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (malformedPath(pathname)) return new NextResponse("Bad Request", { status: 400 });
  const res = intl(req);
  // ?ref=CODE on any page: remember it for sign-up (first-party, 30 days). Tracking only; nothing is paid for it.
  const ref = parseReferralCode(req.nextUrl.searchParams.get("ref"));
  if (ref && !req.cookies.get(REFERRAL_COOKIE)) {
    res.cookies.set(REFERRAL_COOKIE, ref, { maxAge: REFERRAL_COOKIE_DAYS * 86_400, httpOnly: true, sameSite: "lax", secure: req.nextUrl.protocol === "https:", path: "/" });
  }
  return res;
}

export const config = {
  // Pages only (locale routing). API routes skip the middleware: on Cloudflare running it cost ~3 ms of the 10 ms CPU
  // budget per request (error 1102). The malformed-path check and the request id for /api are done by the Worker entry
  // (worker.ts → src/lib/server/edge-fast.ts) and, on Node, by route() in src/lib/server/api.ts.
  matcher: ["/((?!api|_next|_vercel|.*\\..*).*)"],
};
