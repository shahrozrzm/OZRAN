import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "./db";
import { withUserLock } from "./user-lock";
import { Errors } from "./api";
import { enforceRateLimit } from "./rate-limit";

/**
 * Developer API keys. Read-only by design: there is no scope that creates, signs or sends anything, so a leaked key
 * can read the owner's own records but can never move funds (OZRAN never holds keys that could).
 *
 * Format: `ozr_` + 32 random bytes (base64url). Only the SHA-256 is stored; the key is shown once at creation.
 * Keys authenticate only through `Authorization: Bearer`; cookies never authenticate /api/v1 routes, so they cannot
 * be called cross-site with a user's session.
 */
export const API_SCOPES = ["account:read", "transactions:read", "creator:read"] as const;
export type ApiScope = (typeof API_SCOPES)[number];
export const MAX_ACTIVE_KEYS = 10;
export const KEY_RATE_LIMIT = { limit: 120, windowMs: 60_000 };
const PREFIX = "ozr_";

export const hashApiKey = (key: string) => createHash("sha256").update(key).digest("hex");

export function newApiKey() {
  const key = PREFIX + randomBytes(32).toString("base64url");
  return { key, prefix: key.slice(0, PREFIX.length + 6), keyHash: hashApiKey(key) };
}

export async function createApiKey(userId: string, input: { name: string; scopes: ApiScope[]; expiresInDays?: number }) {
  const { key, prefix, keyHash } = newApiKey();
  const row = await withUserLock(userId, async (tx) => {
    const active = await tx.apiKey.count({ where: { userId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } });
    if (active >= MAX_ACTIVE_KEYS) throw Errors.badRequest(`At most ${MAX_ACTIVE_KEYS} active keys; revoke one first`);
    return tx.apiKey.create({
      data: { userId, name: input.name, prefix, keyHash, scopes: [...new Set(input.scopes)], expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null },
      select: { id: true, name: true, prefix: true, scopes: true, expiresAt: true, createdAt: true },
    });
  });
  return { ...row, key };
}

export const listApiKeys = (userId: string) => db.apiKey.findMany({
  where: { userId }, orderBy: { createdAt: "desc" },
  select: { id: true, name: true, prefix: true, scopes: true, expiresAt: true, lastUsedAt: true, revokedAt: true, createdAt: true },
});

/** Authenticates a /api/v1 request by bearer key and checks one scope. Rate limited per key. */
export async function requireApiKey(req: Request, scope: ApiScope) {
  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(ozr_[A-Za-z0-9_-]{43})$/.exec(auth.trim());
  if (!m) throw Errors.unauthorized();
  const row = await db.apiKey.findUnique({ where: { keyHash: hashApiKey(m[1]) }, include: { user: { select: { id: true, status: true } } } });
  const now = new Date();
  if (!row || row.revokedAt || (row.expiresAt && row.expiresAt <= now) || row.user.status === "DELETED") throw Errors.unauthorized();
  // Suspending ends every session; a key must not be a way around it (BUG-081).
  if (row.user.status === "SUSPENDED") throw Errors.forbidden("This account is suspended");
  if (row.user.status === "RESTRICTED") throw Errors.forbidden("This account is restricted");
  if (!row.scopes.includes(scope)) throw Errors.forbidden(`This key lacks the ${scope} scope`);
  await enforceRateLimit(`apikey:${row.id}`, KEY_RATE_LIMIT.limit, KEY_RATE_LIMIT.windowMs);
  // At most one write a minute per key, so busy keys do not turn every read into a write.
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > 60_000) {
    await db.apiKey.update({ where: { id: row.id }, data: { lastUsedAt: now } }).catch(() => null);
  }
  return { userId: row.user.id, keyId: row.id };
}
