# Database operations

**Production:** Neon Postgres, reached from the Worker through Cloudflare Hyperdrive (pooled; query caching kept **off** by the deploy workflow so reads are never stale). **Schema:** `prisma/schema.prisma`, 70 models, 31 migrations (2026-12-25).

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

## Retention (`src/lib/server/retention.ts`, in the monitor job)

In every run, at most 5,000 rows per table:

| Table | Kept |
|---|---|
| `RateLimitBucket` | windows that ended in the last hour |
| `WebhookDelivery` | pending ones always; finished ones for 30 days |

Once a day (the 03:31 UTC run), at most 20,000 rows per table. The privacy policy states these limits:

| Table | Kept |
|---|---|
| `LoginEvent` | 90 days, successful and failed sign-ins (the checks for invited accounts look back that far) |
| `Session` | until 60 days after it expired, so at most 90 days after its last use |
| `WalletSignature` (sign-in challenges) | until a day after it expired |
| `AuditLog` | the entries for good; their IP address for 90 days. The database trigger allows clearing the address and nothing else, and the hash chain does not contain it |
| Fee receipts, token creations | never deleted by retention |

## Account deletion (`src/lib/server/account-deletion.ts`)

`DELETE /api/me` runs one SQL statement, so an account is closed completely or not at all. The lists in that file say for every table with a link to `User` whether its rows are removed, lose the link or stay, and why; `tests/unit/account-deletion.test.ts` compares them with `prisma/schema.prisma`, so a new table cannot be forgotten.

- **Removed:** profile, sign-in methods, sessions, wallet links, settings, notifications, push devices, watchlists, followed wallets, price alerts, copy settings and automations, trading history, API keys, webhooks, invitations, second factor, support tickets, sign-in challenges; unpublished projects and vault entries nobody else uses.
- **Lose the link:** tokens, transactions, fee receipts, membership and proposals in shared vaults.
- **Stay with an anonymous row:** token creations (purchase records), sale records, published projects, shared vaults, sign-in records (90 days), the audit log.

Accounts closed before 2026-12-25 kept part of these rows; the daily run finds and finishes them.

## Migrations
- Created with `npx prisma migrate dev --create-only`, reviewed, applied by the deploy workflow with `prisma migrate deploy` **before** the new code goes live.
- Only additive migrations are allowed without a written plan. Each one notes its rollback (e.g. this mission: `DROP INDEX "AuditLog_createdAt_idx"`; drop the webhook/referral/incident tables).
- `CREATE INDEX` without `CONCURRENTLY` briefly blocks writes to that table; acceptable at current sizes, use a manual `CREATE INDEX CONCURRENTLY` for tables over ~1 M rows.

## Health
- `GET /api/health?ready=1` runs `select 1` with a 3 s budget and returns 503 when it fails.
- The uptime workflow checks the site every 15 minutes.
