# Database operations

**Production:** Neon Postgres, reached from the Worker through Cloudflare Hyperdrive (pooled; query caching kept **off** by the deploy workflow so reads are never stale). **Schema:** `prisma/schema.prisma`, 63 models, 27 migrations (2026-12-16).

## Connections
- Workers cannot share a socket between requests, so `src/lib/server/db.ts` creates one client per request; Hyperdrive pools the real connections near the database.
- Node (local, CI): one shared client and pool per process.

## Query rules
- Every list endpoint is paginated (`take` ≤ 50 on user-facing lists; cursor `before` on `/api/v1/me/transactions`). CSV exports are capped (audit: 50,000 rows).
- Financial records (fee receipts, token creations, sale contributions) are written in transactions or with unique keys; nothing financial is cached.
- Rate-limit counters that protect accounts use one atomic upsert (`RateLimitBucket`).

## Measured (local Postgres, 2026-12-16, small data set)

| Query | Before | After |
|---|---|---|
| Admin audit list (`ORDER BY createdAt DESC LIMIT 50`, 3,788 rows) | Seq scan + sort, 1.42 ms | Index scan on new `AuditLog_createdAt_idx`, 0.09 ms |
| Notifications for a user | Index scan, 0.08 ms | — |
| Due webhook deliveries | uses `(status, nextAttemptAt)` index once the table grows | — |

Production query timings have **not** been measured; Neon's console shows them per query.

## Retention (`src/lib/server/retention.ts`, every 5 minutes, ≤ 5,000 rows per statement)

| Table | Kept |
|---|---|
| `RateLimitBucket` | windows that ended in the last hour |
| `WebhookDelivery` | pending ones always; finished ones for 30 days |
| Audit, fees, token creations, users | never deleted by retention (account deletion is separate and documented in the privacy policy) |

## Migrations
- Created with `npx prisma migrate dev --create-only`, reviewed, applied by the deploy workflow with `prisma migrate deploy` **before** the new code goes live.
- Only additive migrations are allowed without a written plan. Each one notes its rollback (e.g. this mission: `DROP INDEX "AuditLog_createdAt_idx"`; drop the webhook/referral/incident tables).
- `CREATE INDEX` without `CONCURRENTLY` briefly blocks writes to that table; acceptable at current sizes, use a manual `CREATE INDEX CONCURRENTLY` for tables over ~1 M rows.

## Health
- `GET /api/health?ready=1` runs `select 1` with a 3 s budget and returns 503 when it fails.
- The uptime workflow checks the site every 15 minutes.
