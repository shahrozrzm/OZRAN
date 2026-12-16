# Capacity and performance report

## What was measured (2026-12-16)

**Environment:** this mission's build container (4 vCPU, 16 GB), production build (`next start`, one Node process), local Postgres. Tool: `autocannon` 8, 50 connections, 10 s per endpoint, no compression. These numbers describe **one Node process on this machine**, not Cloudflare Workers, which run many isolates in many locations. They are useful for comparing pages and finding bottlenecks, not as production capacity.

| Endpoint | Req/s (avg) | p50 | p97.5 | p99 | Errors |
|---|---|---|---|---|---|
| `GET /api/health` | 591–613 | 80 ms | 113–118 ms | 129–131 ms | 0 |
| `GET /fa` (prerendered home) | 329–339 | 145–151 ms | 179–182 ms | 287–301 ms | 0 |
| `GET /roadmap` before fix (rendered per request) | 50 | 925 ms | 1,240 ms | 1,243 ms | 0 |
| `GET /roadmap` after fix (prerendered) | 326 | 150 ms | 193 ms | 228 ms | 0 |
| `GET /api/platform/incidents` | 660 (59 × 200, rest 429) | 77 ms | 92 ms | 128 ms | 0 |

## Findings
1. **Bottleneck found and fixed:** `/roadmap` had become dynamic (it read `searchParams`), costing ~20 ms of CPU per request. It is prerendered again with client-side filtering: **6.5× throughput**.
2. **Spike protection works:** one client hammering a public API gets HTTP 429 after its quota (60/min) instead of reaching the database.
3. Prerendered HTML is large uncompressed (224–282 KB) because client translations are embedded. Measured compressed: 46 KB (`/roadmap`), 53 KB (`/fa/roadmap`), 59 KB (`/fa`) with gzip locally; live `/fa` from Cloudflare 56 KB. Next step: split client message namespaces per page.
4. Database: indexed queries run in < 0.1 ms locally; one missing index (audit list) was added.

## Not measured (needs owner approval or a staging environment)
- Load against Cloudflare Workers + Neon (would consume quotas and could affect real users).
- Concurrent wallet sessions, webhook delivery throughput at volume, RPC latency under load with a paid provider.
- Failure recovery under load (database failover, provider outage).

## How to repeat
```
npx next build && npx next start -p 3100
npx -y autocannon@8 -c 50 -d 10 http://localhost:3100/roadmap
```
