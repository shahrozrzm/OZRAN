import { Errors } from "./api";

/**
 * Fixed-window rate limiter, in two stages:
 *
 *  1. In memory, per instance: free, and refuses at once when this instance alone is over the limit.
 *  2. Shared, in Postgres (table RateLimitBucket): one atomic upsert per request, so every Worker instance counts
 *     against the same window. Without it, N instances would together allow N × the limit.
 *
 * High-volume read endpoints (LOCAL_ONLY below) skip stage 2: their limits protect the upstream APIs, not accounts or
 * funds, and a database write per market or RPC read would cost more than it protects. If the database is unreachable
 * the in-memory result stands (requests keep working, limited per instance) and the failure is logged.
 */
type Bucket = { count: number; resetAt: number };
type Result = { allowed: boolean; remaining: number; retryAfter: number };
const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

/** Key prefixes (the part before the first ":") that stay per instance. Everything else is shared. */
export const LOCAL_ONLY = new Set(["network", "market", "chart", "rpc", "quote", "search", "similar", "dca-orders", "limit-orders", "sim"]);

const prefix = (key: string) => key.split(":", 1)[0];
/** Off in unit tests (no database) unless a test turns it on; RATE_LIMIT_STORE=memory turns it off anywhere. */
const sharedEnabled = () => process.env.RATE_LIMIT_STORE !== "memory" && (process.env.NODE_ENV !== "test" || process.env.RATE_LIMIT_STORE === "db");

export function rateLimit(key: string, limit: number, windowMs: number): Result {
  const now = Date.now();
  if (now - lastSweep > 60_000) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    lastSweep = now;
  }
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfter: 0 };
  }
  b.count += 1;
  if (b.count > limit) return { allowed: false, remaining: 0, retryAfter: Math.ceil((b.resetAt - now) / 1000) };
  return { allowed: true, remaining: limit - b.count, retryAfter: 0 };
}

let warned = false;
/** Stage 2: counts this hit in the shared window and returns the shared verdict, or null if the store is unavailable. */
export async function sharedRateLimit(key: string, limit: number, windowMs: number): Promise<Result | null> {
  try {
    const { db } = await import("./db");
    const rows = await db.$queryRaw<{ count: number; resetAt: Date }[]>`
      INSERT INTO "RateLimitBucket" ("key", "count", "resetAt")
      VALUES (${key}, 1, now() + ${windowMs} * interval '1 millisecond')
      ON CONFLICT ("key") DO UPDATE SET
        "count"   = CASE WHEN "RateLimitBucket"."resetAt" <= now() THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
        "resetAt" = CASE WHEN "RateLimitBucket"."resetAt" <= now() THEN EXCLUDED."resetAt" ELSE "RateLimitBucket"."resetAt" END
      RETURNING "count", "resetAt"`;
    // Prune old windows now and then; each row is at most one per key, so this stays small.
    if (Math.random() < 0.01) await db.$executeRaw`DELETE FROM "RateLimitBucket" WHERE "resetAt" < now() - interval '1 hour'`;
    const r = rows[0];
    if (!r) return null;
    const count = Number(r.count);
    if (count > limit) return { allowed: false, remaining: 0, retryAfter: Math.max(1, Math.ceil((r.resetAt.getTime() - Date.now()) / 1000)) };
    return { allowed: true, remaining: limit - count, retryAfter: 0 };
  } catch (e) {
    if (!warned) { warned = true; console.error("rate limit: shared store unavailable, using per-instance limits", (e as Error).message); }
    return null;
  }
}

export async function enforceRateLimit(key: string, limit: number, windowMs: number) {
  const local = rateLimit(key, limit, windowMs);
  if (!local.allowed) throw Errors.rateLimited(local.retryAfter);
  if (LOCAL_ONLY.has(prefix(key)) || !sharedEnabled()) return;
  const shared = await sharedRateLimit(key, limit, windowMs);
  if (shared && !shared.allowed) throw Errors.rateLimited(shared.retryAfter);
}

export function __resetRateLimits() {
  buckets.clear();
}
