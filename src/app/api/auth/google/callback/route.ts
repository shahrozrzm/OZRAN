import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { db } from "@/lib/server/db";
import { bootstrapAdmin, createSession, getSession, recordFailedLogin } from "@/lib/server/session";
import { createUser } from "@/lib/server/users";
import { attachReferral } from "@/lib/server/referrals";
import { audit } from "@/lib/server/audit";
import { notify } from "@/lib/server/notify";
import { sanitizeNext } from "@/lib/auth/redirect";
import { siteOrigin } from "@/lib/site-address";

const Stored = z.object({ state: z.string(), verifier: z.string(), mode: z.enum(["login", "link"]), next: z.string() });
const UserInfo = z.object({
  sub: z.string(),
  email: z.string().email().optional(),
  email_verified: z.boolean().optional(),
  name: z.string().optional(),
  picture: z.string().url().optional(),
});

export async function GET(req: NextRequest) {
  const env = serverEnv();
  const site = siteOrigin(new URL(req.url).host, env.appUrl);
  const back = (err: string) => NextResponse.redirect(new URL(`/auth?error=${err}`, site));
  const jar = await cookies();
  const raw = jar.get("ozran_oauth")?.value;
  jar.delete({ name: "ozran_oauth", path: "/api/auth/google" });

  const parsed = Stored.safeParse(raw ? safeJson(raw) : null);
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (!parsed.success || !code || !state || state !== parsed.data.state) {
    await recordFailedLogin("google", null, "bad_state");
    return back("oauth_state");
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.googleClientId,
        client_secret: env.googleClientSecret,
        redirect_uri: `${site}/api/auth/google/callback`,
        grant_type: "authorization_code",
        code_verifier: parsed.data.verifier,
      }),
    });
    if (!tokenRes.ok) throw new Error(`token exchange ${tokenRes.status}`);
    const { access_token } = (await tokenRes.json()) as { access_token: string };
    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${access_token}` } });
    if (!infoRes.ok) throw new Error(`userinfo ${infoRes.status}`);
    const info = UserInfo.parse(await infoRes.json());
    if (!info.email || !info.email_verified) return back("email_unverified");

    const account = await db.account.findUnique({ where: { provider_providerAccountId: { provider: "google", providerAccountId: info.sub } }, include: { user: true } });

    if (parsed.data.mode === "link") {
      const ctx = await getSession();
      if (!ctx) return back("session_required");
      if (account && account.userId !== ctx.user.id) return NextResponse.redirect(new URL("/app/settings?tab=account&error=google_in_use", site));
      if (!account) {
        await db.account.create({ data: { userId: ctx.user.id, provider: "google", providerAccountId: info.sub, email: info.email } });
        if (!ctx.user.email) {
          const taken = await db.user.findUnique({ where: { email: info.email.toLowerCase() } });
          if (!taken) await db.user.update({ where: { id: ctx.user.id }, data: { email: info.email.toLowerCase(), emailVerified: new Date() } });
        }
        await audit({ action: "user.google_linked", category: "user", actorId: ctx.user.id });
        await notify(ctx.user.id, "ACCOUNT_UPDATE", { title: "notifications.googleLinked.title", body: "notifications.googleLinked.body" });
      }
      return NextResponse.redirect(new URL("/app/settings?tab=account&linked=google", site));
    }

    let userId: string;
    if (account) {
      if (account.user.status === "SUSPENDED" || account.user.status === "DELETED") {
        await recordFailedLogin("google", info.email, "account_suspended");
        return back("suspended");
      }
      userId = account.userId;
    } else {
      const byEmail = await db.user.findUnique({ where: { email: info.email.toLowerCase() } });
      // A suspended or deleted account is not signed in (nor given a Google link) by matching its email either.
      if (byEmail && (byEmail.status === "SUSPENDED" || byEmail.status === "DELETED")) {
        await recordFailedLogin("google", info.email, "account_suspended");
        return back("suspended");
      }
      const user = byEmail ?? (await createUser({ email: info.email, displayName: info.name, avatarUrl: info.picture, emailVerified: new Date() }));
      await db.account.create({ data: { userId: user.id, provider: "google", providerAccountId: info.sub, email: info.email } });
      userId = user.id;
      if (!byEmail) {
        await audit({ action: "user.registered", category: "user", actorId: userId, meta: { method: "google" } });
        await attachReferral(userId);
      }
    }
    await bootstrapAdmin(userId, { email: info.email });
    await createSession(userId, "google");
    await audit({ action: "auth.login", category: "auth", actorId: userId, meta: { method: "google" } });
    // Checked again here: the cookie is ours, but the redirect target must never depend on that alone.
    return NextResponse.redirect(new URL(sanitizeNext(parsed.data.next), site));
  } catch (e) {
    console.error("[google] callback failed", e);
    await recordFailedLogin("google", null, "exchange_failed");
    return back("oauth_failed");
  }
}

function safeJson(s: string) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
