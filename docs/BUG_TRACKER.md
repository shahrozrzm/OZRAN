# Bug tracker (live Devnet QA)

Started 2026-12-16. Each entry: reproduction, root cause, fix, regression test, status. Statuses: OPEN, FIXED (branch),
FIXED (deployed), WON'T FIX, NOT A BUG. "Deployed" only after the live Worker reports the fixing commit.

| ID | Severity | Area | Title | Status |
|---|---|---|---|---|
| BUG-001 | Critical | Server RPC | Every server-side Solana RPC call fails on Cloudflare Workers | **FIXED (deployed)** — owner-approved deploy of 1f0e296, 2026-12-16 ~22:30 UTC |
| BUG-002 | P1 | Hosting | Requests fail with Cloudflare error 1102 (CPU limit) | Code fixes deployed; **the Free plan's limit remains**. Numbers: [RELEASE_CANDIDATE_REPORT.md](RELEASE_CANDIDATE_REPORT.md) section 2 |
| BUG-003 | Low (test) | E2E | Wallet-picker test hard-coded `localhost` in the MetaMask link | FIXED on branch (test only) |
| BUG-004 | Low (test) | E2E | Motion test failed in WebKit dev mode (Strict Mode left sections hidden) | FIXED and deployed (facfec4) |
| BUG-005 to BUG-021 | - | - | Found in the audit of 2026-12-17 and after | `BUG_REGISTER.md` on the branch `claude/stability-validation`. Still open: BUG-019 (market data limit), BUG-020 (late GitHub schedules) |
| BUG-022 | P0 | Database | Production database out of its monthly allowance, 12-22 to 12-23 | Recovered and fix deployed 2026-12-23; compute hours not measured ([DATABASE_SLEEP.md](DATABASE_SLEEP.md)) |
| BUG-023 | P1 | Interface | One late file that cannot be downloaded replaced the whole site with an error page | **FIXED (deployed)** cfd40fb, 2026-12-23 |
| BUG-024 | P3 | Languages | An `/en/...` link opens in the visitor's earlier language while the service worker (`public/sw.js`) is active | OPEN. Reproduced on the live site 2026-12-23: wrong with the service worker, right with it blocked |

## BUG-001 — server-side RPC broken on Workers (regression from ae21aa0)
- **Found:** Phase A, 2026-12-16 ~22:00 UTC. Live `/api/status` reported `rpcDevnet: down` and `rpcMainnet: down`
  ("Solana RPC is unreachable") while the browser RPC proxy `/api/rpc/devnet` answered normally.
- **Reproduce:** `curl https://ozran.nova-eb45ca.workers.dev/api/status` → `rpcDevnet.state = "down"`.
- **Root cause:** `src/lib/server/rpc.ts` (commit ae21aa0, 2026-12-16 17:06 UTC) passed `redirect: "error"` to `fetch`.
  Node (unit/e2e tests) accepts it; the Cloudflare Workers runtime throws `TypeError: Invalid redirect value. Use "follow"
  or "manual". To use "error", enable the fetch_redirect_error compatibility flag.` Reproduced locally in workerd
  (wrangler 4, compatibility date 2026-11-01, the project's flags).
- **Impact (since ~17:13 UTC deploy):** the 24 server modules that call `rpc()` — token creation verification, trade
  recording, scanners, Trust Score, curve pages, vaults, copy trading signals/executors, monitoring, admin revenue and
  reconciliation, project submission checks. No funds at risk (the server never signs user transactions; failed
  verification refuses to record), but these features do not work on the live site.
- **Fix:** `redirect: "manual"`; any 3xx is treated as an outage and the next endpoint is tried (a redirect is still
  never followed).
- **Regression tests:** `tests/unit/rpc-failover.test.ts` (fetch that rejects `"error"` like Workers; 3xx fails over
  without following) and `tests/unit/workers-compat.test.ts` (no `redirect: "error"` anywhere in `src/` or `worker.ts`).
  All three fail on the old code and pass on the fix.
- **Deployed and verified (2026-12-16 ~22:30 UTC):** owner approved; commit 1f0e296 deployed (run 49919936771). The new
  post-deploy smoke test passed on attempt 1 (live build `1f0e2968ff5a`, database and Devnet RPC operational). Live
  `/api/status` 3×: `rpcDevnet` and `rpcMainnet` operational. A real server-RPC feature, the live token scanner, returned
  the Devnet Token-2022 mint `4fh5QvMj…` with supply 1000000500, mint/freeze authority null, immutable metadata and
  creation signature `2evFuFeb…` — matching the chain.
- **Prevention:** deploy workflow now runs a post-deploy smoke test against the live Worker (build id, database and
  Devnet RPC state from `/api/status`). Takes effect once merged.

## BUG-002 — Cloudflare Workers CPU limit (error 1102)
- **Found:** Phase G, 2026-12-16 ~22:05 UTC.
- **Reproduce:** request any endpoint at ~1 request / 2–4 s, e.g. `/api/health`; a share of responses are HTTP 503 with
  body "Error code: 1102".
- **Evidence:** read-only `wrangler tail` via the diagnostics workflow (run 49918091574, aggregates only):
  50 events → `fetch:ok` 40, `fetch:exceededCpu` 7, `cron:ok` 3; exception `Error: Worker exceeded CPU time limit.` ×9.
  Affected routes included `/api/health`, `/api/status`, `/fa`, `/fa/roadmap` — i.e. not one heavy endpoint.
  Own sampling: 10 of 45 (22%), 10 of 50 (20%); during a burst of authenticated API tests most requests needed retries.
- **Root cause (measured):** the Workers Free plan allows 10 ms CPU per request. `src/lib/server/db.ts` built a new
  `PrismaClient` for every request on Workers (a socket may not cross requests). Building one runs Prisma's query
  compiler over the whole schema: measured on Node, constructor 27 ms + connect 9 ms + first query 18 ms of CPU, versus
  1–2 ms for a query on an existing client. Every database route paid this on every request. Prerendered pages were
  checked and are already served from the static-assets cache in production (`x-opennext-cache: HIT` on live `/fa/roadmap`).
- **Fix (branch `claude/live-qa`, not deployed):** one `PrismaClient` per Worker instance over a request-scoped driver
  adapter (`src/lib/server/db-adapter.ts`): each request still gets its own connection (opened on its first query,
  reused by its later queries and transactions); only the compiled client is shared. Node is unchanged.
- **Measured in workerd** (local `wrangler dev`, production build, CPU time of the workerd processes, 50 sequential
  requests per route; each figure includes ~11 ms of local proxy/harness overhead, see `/api/health` which has no DB):

  | Route | Before | After |
  |---|---|---|
  | `/api/health` (no DB) | 14.0 ms | 11.4 ms |
  | `/api/health?ready=1` | 74.4 ms | 17.2 ms |
  | `/api/projects` | 100.0 ms | 17.4 ms |
  | `/api/governance` | 89.6 ms | 16.4 ms |
  | `/fa`, `/fa/roadmap` (cached pages) | 21.2 / 18.2 ms | 16.6 / 16.0 ms |

  Local CPU is not Cloudflare's CPU, so whether every request now fits in 10 ms on the Free plan is **not verified** until
  deployed and re-sampled.
- **Checks on the fix:** unit `tests/unit/db-adapter.test.ts` (one connection per request, reused; new request → new
  connection; failed connect retried; dispose leaves request connections alone); real-database
  `tests/integration/db-adapter.db.test.ts` (one client, one connection per request, interactive transaction commit and
  rollback). In workerd with the fix: 30 concurrent `/api/health?ready=1` all 200; SIWS sign-in/out flow 15/16 (the one
  failure is the local URI vs configured APP_URL, a local artifact); Phase G security script 23/23; no
  "cross-request I/O" errors in the workerd log. Full vitest: 115 files, 632 passed, 1 skipped; tsc and eslint clean.
- **Known limit:** Prisma batches `findUnique` calls made in the same tick on one client. Two requests in the same
  instance could have such calls batched onto the first request's connection; both wait for the same result, so the
  connection outlives the batch. Not observed in testing.
- **Options if still over the limit after deploy:** Workers Paid plan (USD 5/month) — owner decision.
- **Impact:** intermittent 503s on any page or API call, including sign-in and writes. Users see Cloudflare's error page.
