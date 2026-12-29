import "server-only";
import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { db } from "./db";
import { serverEnv } from "@/lib/env";
import { Errors } from "./api-errors";
import type { Permission } from "@/lib/auth/permissions";
import { matchStep, toBase32 } from "@/lib/totp";

/**
 * Second factor for administrators: an authenticator app, with single-use recovery codes. Once an administrator turns it
 * on, every admin API refuses their session until a code is given, and asks again after SECOND_FACTOR_MS. So a stolen
 * session cookie, or a wallet signature obtained by phishing, does not open the admin area.
 *
 * The secret is encrypted (AES-256-GCM) with a key derived from SESSION_SECRET, so a copy of the database alone does not
 * reveal it. Changing SESSION_SECRET makes stored secrets unreadable: see docs/OPERATIONS_AND_RECOVERY.md.
 */
export const SECOND_FACTOR_MS = 12 * 60 * 60 * 1000;
const RECOVERY_CODES = 8;
/** No 0/O or 1/I/L, so a code can be copied from paper. */
const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

async function key() {
  const { sessionSecret } = serverEnv();
  if (!sessionSecret) throw new Error("SESSION_SECRET is not set");
  const raw = createHmac("sha256", sessionSecret).update("ozran-second-factor-key").digest();
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** The user id is bound to the ciphertext, so a row copied to another account does not decrypt. */
export async function seal(text: string, userId: string) {
  const iv = randomBytes(12);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: Buffer.from(userId) }, await key(), Buffer.from(text));
  return `${iv.toString("base64url")}.${Buffer.from(data).toString("base64url")}`;
}
export async function open(sealed: string, userId: string) {
  const [iv, data] = sealed.split(".").map((x) => Buffer.from(x, "base64url"));
  return Buffer.from(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: Buffer.from(userId) }, await key(), data)).toString("utf8");
}

const normal = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** Codes carry about 49 bits of randomness and guesses are rate-limited, so a fast hash bound to the account is enough. */
const hashCode = (code: string, userId: string) => createHash("sha256").update(`ozran-recovery:${userId}:${normal(code)}`).digest("hex");
function newRecoveryCodes() {
  return Array.from({ length: RECOVERY_CODES }, () => {
    const c = Array.from({ length: 10 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join("");
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
}

export async function secondFactorState(userId: string, sessionId: string) {
  const f = await db.adminSecondFactor.findUnique({ where: { userId }, select: { confirmedAt: true, recovery: true } });
  if (!f?.confirmedAt) return { enabled: false, verified: false, recoveryLeft: 0 };
  return { enabled: true, verified: await passed(sessionId), recoveryLeft: f.recovery.length };
}

async function passed(sessionId: string) {
  const p = await db.adminSecondFactorPass.findUnique({ where: { sessionId } });
  return !!p && Date.now() - p.at.getTime() < SECOND_FACTOR_MS;
}

/** Throws unless the administrator has no second factor, or gave it in this session within the last 12 hours. */
export async function assertSecondFactor(userId: string, sessionId: string) {
  const f = await db.adminSecondFactor.findUnique({ where: { userId }, select: { confirmedAt: true } });
  if (f?.confirmedAt && !(await passed(sessionId))) throw Errors.secondFactor();
}

/** For pages that show staff more than others: the permission counts only when the second factor, if on, was given. */
export async function hasStaffAccess(ctx: { user: { id: string; status?: string }; session: { id: string }; permissions: readonly string[] }, permission: Permission) {
  if (!ctx.permissions.includes(permission) || ctx.user.status === "RESTRICTED") return false;
  const f = await db.adminSecondFactor.findUnique({ where: { userId: ctx.user.id }, select: { confirmedAt: true } });
  return !f?.confirmedAt || passed(ctx.session.id);
}

const markPassed = (sessionId: string) => db.adminSecondFactorPass.upsert({ where: { sessionId }, create: { sessionId, at: new Date() }, update: { at: new Date() } });

/** Starts (or restarts) setting it up. Nothing is asked for until a first code confirms that the app has the secret. */
export async function beginSecondFactor(userId: string) {
  const existing = await db.adminSecondFactor.findUnique({ where: { userId }, select: { confirmedAt: true } });
  if (existing?.confirmedAt) throw Errors.conflict("The second factor is already on");
  const secret = toBase32(randomBytes(20));
  const data = { secret: await seal(secret, userId), recovery: [], lastStep: 0, createdAt: new Date() };
  await db.adminSecondFactor.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return secret;
}

/** Marks the step as used. False when another request used the same or a later code first. */
async function spendStep(userId: string, step: number, data: { confirmedAt?: Date; recovery?: string[] } = {}) {
  const r = await db.adminSecondFactor.updateMany({ where: { userId, lastStep: { lt: step } }, data: { lastStep: step, ...data } });
  return r.count === 1;
}

/** Turns it on with the first code. The recovery codes are returned once and only their hashes are kept. */
export async function confirmSecondFactor(userId: string, sessionId: string, code: string) {
  const f = await db.adminSecondFactor.findUnique({ where: { userId } });
  if (!f || f.confirmedAt) throw Errors.conflict("Start setting up the second factor again");
  const step = matchStep(await open(f.secret, userId), code, f.lastStep);
  if (step === null) throw Errors.wrongCode();
  const codes = newRecoveryCodes();
  if (!(await spendStep(userId, step, { confirmedAt: new Date(), recovery: codes.map((c) => hashCode(c, userId)) }))) throw Errors.wrongCode();
  await markPassed(sessionId);
  return codes;
}

/** Accepts an app code or a recovery code, each at most once, and remembers it for this session. */
export async function verifySecondFactor(userId: string, sessionId: string, code: string): Promise<"app" | "recovery"> {
  const f = await db.adminSecondFactor.findUnique({ where: { userId } });
  if (!f?.confirmedAt) throw Errors.conflict("The second factor is not on");
  if (/^\d{6}$/.test(code)) {
    const step = matchStep(await open(f.secret, userId), code, f.lastStep);
    if (step === null || !(await spendStep(userId, step))) throw Errors.wrongCode();
    await markPassed(sessionId);
    return "app";
  }
  const hash = hashCode(code, userId);
  const used = f.recovery.includes(hash)
    // Taken out of the list as it is now, not of the one read above: two codes used at once are both used up (BUG-045).
    && (await db.$executeRaw`UPDATE "AdminSecondFactor" SET "recovery" = array_remove("recovery", ${hash}) WHERE "userId" = ${userId} AND ${hash} = ANY("recovery")`) === 1;
  if (!used) throw Errors.wrongCode();
  await markPassed(sessionId);
  return "recovery";
}

/** Turns it off and forgets which sessions had passed. */
export async function removeSecondFactor(userId: string) {
  const [r] = await db.$transaction([
    db.adminSecondFactor.deleteMany({ where: { userId } }),
    db.adminSecondFactorPass.deleteMany({ where: { session: { userId } } }),
  ]);
  return r.count > 0;
}
