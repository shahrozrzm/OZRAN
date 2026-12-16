# Infrastructure architecture

## Shape

One stateless web application, one database, scheduled jobs in the same Worker, and the Solana programs on chain. No microservices: the load does not need them and each would add cost and failure points.

```
Browser (wallet signs every user transaction)
   │ HTTPS
Cloudflare Worker "ozran" (OpenNext build of the Next.js app)
   ├─ static assets (Workers Assets, CDN cached, immutable hashed files)
   ├─ pages (prerendered where possible) and /api/* routes
   ├─ scheduled(): */5 → price-alerts, monitor (+ retention), curves; every minute → copy-automation, webhooks
   │
   ├─ Hyperdrive (pooled connections) ── Neon Postgres (single region)
   ├─ Cache API (per data centre) ─ public market data, stale-on-error copies
   ├─ Solana RPC (configured provider → public fallback for reads)
   └─ public data APIs: Jupiter, DexScreener, GeckoTerminal, CoinGecko
GitHub Actions: deploy, browser matrix, security scans, uptime monitor, daily DB backup, Devnet evidence
```

## Principles in the code

| Principle | How |
|---|---|
| Stateless app | Sessions are a random cookie token stored hashed in the `Session` table; no in-memory state is required for correctness. In-memory caches and limiter counters are only optimisations |
| Critical vs background work | User transactions are built by the server, **signed in the wallet** and sent by the browser. Background jobs (alerts, webhooks, curve indexing, copy automation) run from cron with leases and never hold a user's keys |
| One module cannot take the site down | Each cron job runs in its own request with its own error handling; upstream failures map to 502 with the provider named; market data serves the last good copy on upstream failure |
| Shared limits across instances | Rate limits that protect accounts are counted in Postgres (one atomic upsert); read-heavy limits stay per instance |
| No duplicate financial actions | Sends are never retried by the server RPC client; webhook deliveries and fee receipts have unique keys; jobs take leases |

## Service boundaries

| Boundary | Owner module |
|---|---|
| Auth and sessions | `src/lib/server/session.ts`, `/api/auth/*` |
| Chain reads | `src/lib/server/rpc.ts` (server), `/api/rpc/[network]` (browser proxy, method allowlist) |
| Market data | `src/lib/market/*` with `cached()` |
| Background jobs | `worker.ts` → `/api/cron/*` (cron key derived from `SESSION_SECRET`) |
| Outbound webhooks | `src/lib/server/webhooks.ts` |
| Audit | `src/lib/server/audit.ts` (hash chain) |

## Single points of failure (known)

| Component | Effect if down | Mitigation today | Next step (cost) |
|---|---|---|---|
| Neon (one region) | Sign-in, writes and most API routes fail; static pages and market data keep working | Daily backup workflow (blocked: secrets missing); readiness probe | Neon read replica or PITR plan (paid) |
| Configured RPC | Reads fall back to the public endpoint; sends fail until it recovers | Failover for reads, circuit breaker | Second keyed provider (paid) |
| Cloudflare | Site down | — | Accepted: no affordable alternative at this stage |
