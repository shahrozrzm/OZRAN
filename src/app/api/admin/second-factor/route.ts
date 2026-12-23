import { z } from "zod";
import { clientIp, Errors, ok, parseJson, route } from "@/lib/server/api";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { requirePermission } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { needsFreshSignIn } from "@/lib/auth/permissions";
import { otpauthUrl } from "@/lib/totp";
import { beginSecondFactor, confirmSecondFactor, removeSecondFactor, secondFactorState, verifySecondFactor } from "@/lib/server/second-factor";

const Code = z.strictObject({ code: z.string().trim().min(6).max(20) });
/** Ten guesses in 15 minutes and 40 a day per account, whatever the address or session. */
async function limitGuesses(userId: string) {
  await enforceRateLimit(`second-factor:${userId}`, 10, 15 * 60_000);
  await enforceRateLimit(`second-factor-day:${userId}`, 40, 24 * 60 * 60_000);
}

// These are the only admin routes that work before the code is given: hence `secondFactor: false`.
export const GET = route(async () => {
  const { user, session } = await requirePermission("admin.access", { secondFactor: false });
  return ok(await secondFactorState(user.id, session.id));
});

/** Starts setting it up: the secret for the authenticator app. Not in use until PUT confirms a code. */
export const POST = route(async () => {
  const { user, session } = await requirePermission("admin.access", { secondFactor: false });
  if (needsFreshSignIn("admin.settings.manage", session.createdAt)) throw Errors.signInAgain();
  await enforceRateLimit(`second-factor-setup:${user.id}`, 10, 60 * 60_000);
  const secret = await beginSecondFactor(user.id);
  return ok({ secret, url: otpauthUrl(secret, user.username ?? user.email ?? user.id.slice(-8)) }, { headers: { "Cache-Control": "no-store" } });
});

/** Turns it on with a first code. The recovery codes are shown once. */
export const PUT = route(async (req) => {
  const { user, session } = await requirePermission("admin.access", { secondFactor: false });
  if (needsFreshSignIn("admin.settings.manage", session.createdAt)) throw Errors.signInAgain();
  await limitGuesses(user.id);
  const { code } = await parseJson(req, Code);
  const recoveryCodes = await confirmSecondFactor(user.id, session.id, code);
  await audit({ action: "admin.second_factor.enabled", category: "security", severity: "critical", actorId: user.id, targetType: "User", targetId: user.id, ip: clientIp(req) });
  return ok({ recoveryCodes }, { headers: { "Cache-Control": "no-store" } });
});

/** Gives the code for this session, or `off: true` turns the second factor off (a code is needed for that too). */
export const PATCH = route(async (req) => {
  const { user, session } = await requirePermission("admin.access", { secondFactor: false });
  await limitGuesses(user.id);
  const { code, off } = await parseJson(req, Code.extend({ off: z.boolean().default(false) }));
  if (off && needsFreshSignIn("admin.settings.manage", session.createdAt)) throw Errors.signInAgain();
  let how;
  try { how = await verifySecondFactor(user.id, session.id, code); }
  catch (e) {
    await audit({ action: "admin.second_factor.failed", category: "security", severity: "warning", actorId: user.id, targetType: "User", targetId: user.id, ip: clientIp(req) });
    throw e;
  }
  await audit({ action: how === "recovery" ? "admin.second_factor.recovery_used" : "admin.second_factor.passed", category: "security", severity: how === "recovery" ? "critical" : "info", actorId: user.id, targetType: "User", targetId: user.id, ip: clientIp(req) });
  if (off) {
    await removeSecondFactor(user.id);
    await audit({ action: "admin.second_factor.disabled", category: "security", severity: "critical", actorId: user.id, targetType: "User", targetId: user.id, ip: clientIp(req) });
  }
  return ok(await secondFactorState(user.id, session.id));
});
