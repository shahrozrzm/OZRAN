import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { getSession } from "@/lib/server/session";
import { fail, ipKey } from "@/lib/server/api";
import { sanitizeNext } from "@/lib/auth/redirect";
import { siteOrigin } from "@/lib/site-address";

/** Starts the Google OAuth 2.0 authorization-code flow with PKCE + state. */
export async function GET(req: NextRequest) {
  try {
    await enforceRateLimit(`google-start:${ipKey(req)}`, 20, 60_000);
    const env = serverEnv();
    // Google must send the visitor back to the address they are on: the cookie set below exists only there.
    const site = siteOrigin(new URL(req.url).host, env.appUrl);
    if (!env.googleClientId || !env.googleClientSecret) {
      return NextResponse.redirect(new URL("/auth?error=google_not_configured", site));
    }
    const mode = req.nextUrl.searchParams.get("mode") === "link" ? "link" : "login";
    const next = sanitizeNext(req.nextUrl.searchParams.get("next"));
    // Linking is for the account that asked for it: the callback refuses another one (BUG-110).
    const account = mode === "link" ? (await getSession())?.user.id : undefined;
    if (mode === "link" && !account) return NextResponse.redirect(new URL("/auth?error=session_required", site));
    const state = randomBytes(16).toString("hex");
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");

    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", env.googleClientId);
    url.searchParams.set("redirect_uri", `${site}/api/auth/google/callback`);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("prompt", "select_account");

    const res = NextResponse.redirect(url);
    res.cookies.set("ozran_oauth", JSON.stringify({ state, verifier, mode, next, account }), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/auth/google",
      maxAge: 600,
    });
    return res;
  } catch (e) {
    return fail(e);
  }
}
