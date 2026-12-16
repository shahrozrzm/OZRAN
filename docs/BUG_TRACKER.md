# Bug tracker (live Devnet QA)

Started 2026-12-16. Each entry: reproduction, root cause, fix, regression test, status. Statuses: OPEN, FIXED (branch),
FIXED (deployed), WON'T FIX, NOT A BUG. "Deployed" only after the live Worker reports the fixing commit.

| ID | Severity | Area | Title | Status |
|---|---|---|---|---|
| BUG-001 | Critical | Server RPC | Every server-side Solana RPC call fails on Cloudflare Workers | **FIXED (deployed)** — owner-approved deploy of 1f0e296, 2026-12-16 ~22:30 UTC |
| BUG-002 | Critical (availability) | Hosting | ~15–25% of live requests fail with Cloudflare error 1102 (CPU limit) | OPEN — needs owner decision (paid plan) or CPU reduction work |
| BUG-003 | Low (test) | E2E | Wallet-picker test hard-coded `localhost` in the MetaMask link | FIXED on branch (test only) |
| BUG-004 | Low (test) | E2E | Motion test failed in WebKit dev mode (Strict Mode left sections hidden) | FIXED and deployed (facfec4) |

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
- **Root cause (likely):** the Workers Free plan allows 10 ms CPU per request; Next.js (OpenNext) request handling plus
  middleware (locale routing, per-request CSP nonce) is close to or above that on every request, so a share is killed.
  Not yet profiled per route.
- **Options:** (1) Workers Paid plan (USD 5/month; CPU limit 30 s by default) — owner decision, payment; (2) reduce
  CPU per request (edge-cache static pages, lighter middleware) — engineering work, outcome uncertain on the Free plan.
- **Impact:** intermittent 503s on any page or API call, including sign-in and writes. Users see Cloudflare's error page.
