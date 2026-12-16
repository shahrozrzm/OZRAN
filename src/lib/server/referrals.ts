import "server-only";
import { randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { audit } from "./audit";
import { REFERRAL_ALPHABET, REFERRAL_COOKIE, parseReferralCode } from "@/lib/referral-code";

/**
 * Referral tracking only. It records which account invited a new account; nothing is paid, credited or promised.
 * Any reward programme needs the owner's explicit approval and legal review before it is built.
 * A referrer sees counts and dates, never who signed up.
 */
function randomCode() {
  return Array.from({ length: 8 }, () => REFERRAL_ALPHABET[randomInt(REFERRAL_ALPHABET.length)]).join("");
}

export async function referralCodeFor(userId: string): Promise<string> {
  const existing = await db.referralCode.findUnique({ where: { userId } });
  if (existing) return existing.code;
  for (let i = 0; i < 5; i++) {
    try {
      return (await db.referralCode.create({ data: { userId, code: randomCode() } })).code;
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
      const raced = await db.referralCode.findUnique({ where: { userId } });
      if (raced) return raced.code; // another request created it first
    }
  }
  throw new Error("Could not allocate a referral code");
}

/**
 * Called once, right after a new account is created. Reads the ref cookie set by middleware; ignores unknown codes,
 * self-referral and deleted referrers. Never throws: sign-up must not fail because of a referral.
 */
export async function attachReferral(newUserId: string, code?: string | null) {
  try {
    const c = parseReferralCode(code ?? (await cookies()).get(REFERRAL_COOKIE)?.value);
    if (!c) return null;
    const owner = await db.referralCode.findUnique({ where: { code: c }, select: { userId: true, user: { select: { status: true } } } });
    if (!owner || owner.userId === newUserId || owner.user.status === "DELETED") return null;
    const r = await db.referral.create({ data: { referrerId: owner.userId, referredId: newUserId, code: c } });
    await audit({ action: "user.referred", category: "user", actorId: newUserId, targetType: "User", targetId: owner.userId });
    return r;
  } catch {
    return null;
  }
}

export async function referralSummary(userId: string) {
  const code = await referralCodeFor(userId);
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [total, last30, recent] = await Promise.all([
    db.referral.count({ where: { referrerId: userId } }),
    db.referral.count({ where: { referrerId: userId, createdAt: { gte: since } } }),
    db.referral.findMany({ where: { referrerId: userId }, orderBy: { createdAt: "desc" }, take: 20, select: { createdAt: true } }),
  ]);
  return { code, total, last30, recent: recent.map((r) => r.createdAt) };
}
