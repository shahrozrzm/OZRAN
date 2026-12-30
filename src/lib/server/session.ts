import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { isDuplicate } from "./db-errors";
import { db } from "./db";
import { Errors } from "./api";
import { audit } from "./audit";
import { networkOf } from "./client-ip";
import { withinLimit } from "./write-limits";
import { assertSecondFactor } from "./second-factor";
import { notify } from "./notify";
import { serverEnv } from "@/lib/env";
import { maskEmail } from "@/lib/errors/scrub";
import { DEFAULT_ROLES, needsFreshSignIn, type Permission } from "@/lib/auth/permissions";

export const SESSION_COOKIE = "ozran_session";
/** Counted from the sign-in and never extended: the browser drops its cookie then too, so only a copied one could be older (BUG-109). */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function deviceHash(userAgent: string | null) {
  // Coarse fingerprint: browser family + OS. Used only to flag "new device" sign-ins.
  const ua = userAgent ?? "";
  const family = /Firefox/.test(ua) ? "firefox" : /Edg\//.test(ua) ? "edge" : /Chrome/.test(ua) ? "chrome" : /Safari/.test(ua) ? "safari" : "other";
  const os = /Windows/.test(ua) ? "windows" : /Mac OS X/.test(ua) ? "mac" : /Android/.test(ua) ? "android" : /iPhone|iPad/.test(ua) ? "ios" : /Linux/.test(ua) ? "linux" : "other";
  return createHash("sha256").update(`${family}:${os}`).digest("hex").slice(0, 16);
}

async function requestMeta() {
  const h = await headers();
  const ip = h.get("cf-connecting-ip") ?? h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  return { ip, userAgent: h.get("user-agent") };
}

export async function createSession(userId: string, method: "wallet" | "google") {
  const { ip, userAgent } = await requestMeta();
  const token = randomBytes(32).toString("base64url");
  const dHash = deviceHash(userAgent);

  const knownDevice = await db.session.findFirst({ where: { userId, deviceHash: dHash }, select: { id: true } });
  // Old sessions are removed after a while (retention.ts), so "has signed in before" is read from the account itself.
  const before = await db.user.findUnique({ where: { id: userId }, select: { lastLoginAt: true } });
  const newDevice = !knownDevice && !!before?.lastLoginAt;

  // The browser's earlier session ends with its cookie: left alive, it would be valid for weeks with nobody holding it (BUG-082).
  const jar = await cookies();
  const former = jar.get(SESSION_COOKIE)?.value;

  await db.$transaction([
    ...(former ? [db.session.updateMany({ where: { tokenHash: hashToken(former), revokedAt: null }, data: { revokedAt: new Date() } })] : []),
    db.session.create({
      data: {
        tokenHash: hashToken(token),
        userId,
        method,
        userAgent: userAgent?.slice(0, 400),
        ipAddress: ip,
        deviceHash: dHash,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      },
    }),
    db.loginEvent.create({ data: { userId, method, success: true, ipAddress: ip, userAgent: userAgent?.slice(0, 400), newDevice } }),
    db.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } }),
  ]);

  if (newDevice) {
    await notify(userId, "SECURITY_ALERT", {
      title: "notifications.newDevice.title",
      body: "notifications.newDevice.body",
      href: "/app/settings?tab=security",
      data: { ip, method },
    });
    await audit({ action: "auth.new_device_login", category: "security", severity: "warning", actorId: userId, ip: ip ?? undefined });
  }

  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

const HOUR = 3_600_000;

/** Kept for security checks, within bounds: anyone can fail to sign in as often as they like (BUG-083). */
export async function recordFailedLogin(method: string, identifier: string | null, reason: string) {
  const { ip, userAgent } = await requestMeta();
  if (!(await withinLimit(`login-fail:${networkOf(ip ?? "unknown")}`, 60, HOUR))) return;
  await db.loginEvent.create({ data: { method, success: false, reason, identifier, ipAddress: ip, userAgent: userAgent?.slice(0, 400) } });
  // Suspicious activity: repeated failures for the same identifier in 15 minutes.
  if (identifier) {
    const recent = await db.loginEvent.count({
      where: { identifier, success: false, createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) } },
    });
    const who = createHash("sha256").update(identifier).digest("hex").slice(0, 32);
    if (recent >= 5 && (await withinLimit(`login-fail-audit:${who}`, 1, HOUR / 4))) {
      await audit({ action: "auth.repeated_failures", category: "security", severity: "warning", ip: ip ?? undefined, meta: { identifier: maskEmail(identifier), count: recent } });
      const wallet = await db.wallet.findUnique({ where: { address: identifier }, select: { userId: true } });
      if (wallet && (await withinLimit(`login-fail-notice:${who}`, 1, 24 * HOUR))) {
        await notify(wallet.userId, "SECURITY_ALERT", { title: "notifications.failedLogins.title", body: "notifications.failedLogins.body", href: "/app/settings?tab=security" });
      }
    }
  }
}

export type SessionContext = NonNullable<Awaited<ReturnType<typeof getSession>>>;

/** Reads and validates the current session. Cached per request. */
export const getSession = cache(async () => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      user: {
        include: {
          profile: true,
          settings: true,
          wallets: { orderBy: { createdAt: "asc" } },
          adminRole: { include: { permissions: true } },
        },
      },
    },
  });
  if (!session || session.revokedAt || session.expiresAt < new Date() || Date.now() - session.createdAt.getTime() > SESSION_TTL_MS) return null;
  if (session.user.status === "SUSPENDED" || session.user.status === "DELETED") return null;

  if (Date.now() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
  }
  // ADMIN_WALLETS / ADMIN_EMAILS also apply to accounts that were already signed in, or that linked the
  // listed wallet later, so the owner does not have to sign out and in again after setting them.
  if (!session.user.adminRoleId) {
    const env = serverEnv();
    const wallet = session.user.wallets.find((w) => env.adminWallets.includes(w.address))?.address;
    const email = session.user.email && env.adminEmails.includes(session.user.email.toLowerCase()) ? session.user.email : undefined;
    if (wallet || email) {
      await bootstrapAdmin(session.user.id, { wallet, email });
      const role = await db.user.findUnique({ where: { id: session.user.id }, select: { adminRoleId: true, adminRole: { include: { permissions: true } } } });
      if (role?.adminRole) Object.assign(session.user, role);
    }
  }
  const permissions = session.user.adminRole?.permissions.map((p) => p.permission) ?? [];
  return { session, user: session.user, permissions };
});

export async function requireUser() {
  const ctx = await getSession();
  if (!ctx) throw Errors.unauthorized();
  return ctx;
}

export async function requireActiveUser() {
  const ctx = await requireUser();
  if (ctx.user.status === "RESTRICTED") throw Errors.forbidden("Your account is restricted. Contact support.");
  return ctx;
}

/** Every administrative request comes through here. `secondFactor: false` is only for the routes that set up or give the code. */
export async function requirePermission(permission: Permission, opts: { secondFactor?: false } = {}) {
  const ctx = await requireUser();
  if (!ctx.permissions.includes(permission)) {
    if (await withinLimit(`denied:${ctx.user.id}`, 20, HOUR)) await audit({ action: "admin.permission_denied", category: "security", severity: "warning", actorId: ctx.user.id, meta: { permission } });
    throw Errors.forbidden();
  }
  // A restricted administrator keeps the role, not its powers (BUG-081).
  if (ctx.user.status === "RESTRICTED") throw Errors.forbidden("Your account is restricted. Contact support.");
  if (needsFreshSignIn(permission, ctx.session.createdAt)) throw Errors.signInAgain();
  if (opts.secondFactor !== false) await assertSecondFactor(ctx.user.id, ctx.session.id);
  return ctx;
}

export async function destroyCurrentSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.session.updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
  }
  jar.delete(SESSION_COOKIE);
}

export const SUPER_ADMIN = "Super Admin";

/**
 * Only a Super Admin may grant, remove or restrict Super Admin access, or hand out role management (which is
 * equivalent to it). Without this, any holder of admin.roles.manage could make themselves Super Admin or lock one out.
 */
export function assertSuperAdmin(ctx: { user: { adminRole?: { name: string } | null } }, what: string) {
  if (ctx.user.adminRole?.name !== SUPER_ADMIN) throw Errors.forbidden(`Only a Super Admin can ${what}`);
}

/** Grants the Super Admin role to identities listed in ADMIN_WALLETS / ADMIN_EMAILS. */
export async function bootstrapAdmin(userId: string, identity: { wallet?: string; email?: string }) {
  const env = serverEnv();
  const match =
    (identity.wallet && env.adminWallets.includes(identity.wallet)) ||
    (identity.email && env.adminEmails.includes(identity.email.toLowerCase()));
  if (!match) return;
  const role = await ensureRole("Super Admin");
  const user = await db.user.findUnique({ where: { id: userId }, select: { adminRoleId: true } });
  if (user?.adminRoleId === role.id) return;
  await db.user.update({ where: { id: userId }, data: { adminRoleId: role.id } });
  await audit({ action: "admin.bootstrap_grant", category: "admin", severity: "critical", actorId: userId, targetId: userId });
}

/** The role by its name, made when it is missing. Two requests at the same instant may both find it missing: the second takes the first one's. */
export async function ensureRole(name: keyof typeof DEFAULT_ROLES | string) {
  try {
    return await findOrMakeRole(name);
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    return findOrMakeRole(name);
  }
}

async function findOrMakeRole(name: string) {
  const def = DEFAULT_ROLES[name];
  const existing = await db.adminRole.findUnique({ where: { name }, include: { permissions: true } });
  // The Super Admin role always holds every permission, including ones added in later releases.
  if (existing && name === SUPER_ADMIN && def) {
    const have = new Set(existing.permissions.map((p) => p.permission));
    const missing = def.permissions.filter((x) => !have.has(x));
    if (missing.length) await db.adminPermission.createMany({ data: missing.map((permission) => ({ roleId: existing.id, permission })), skipDuplicates: true });
  }
  if (existing || !def) return existing ?? db.adminRole.create({ data: { name } });
  return db.adminRole.create({
    data: { name, description: def.description, permissions: { create: def.permissions.map((permission) => ({ permission })) } },
  });
}
