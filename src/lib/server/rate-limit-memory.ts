/**
 * Stage 1 of the rate limiter (see rate-limit.ts): a fixed window per key, in this instance's memory. Framework-free
 * and database-free so the Worker's fast routes can use it.
 */
type Bucket = { count: number; resetAt: number };
export type RateLimitResult = { allowed: boolean; remaining: number; retryAfter: number };
const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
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

export function __resetMemoryRateLimits() {
  buckets.clear();
}
