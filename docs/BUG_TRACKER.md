# Bug tracker (live Devnet QA)

Started 2026-12-16. Each entry: reproduction, root cause, fix, regression test, status. Statuses: OPEN, FIXED (branch),
FIXED (deployed), WON'T FIX, NOT A BUG. "Deployed" only after the live Worker reports the fixing commit.

| ID | Severity | Area | Title | Status |
|---|---|---|---|---|
| BUG-001 | Critical | Server RPC | Every server-side Solana RPC call fails on Cloudflare Workers | **FIXED (deployed)** — owner-approved deploy of 1f0e296, 2026-12-16 ~22:30 UTC |
| BUG-002 | Critical (availability) | Hosting | Requests fail with Cloudflare error 1102 (CPU limit) | **Root cause confirmed, external limitation documented** (final report [BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md) §8, 2026-12-18). 82.6 % of all CPU is spent in cold-start invocations (first use of Next.js and Prisma in an isolate: 215–950 ms). The jobs' own work is 14–45 ms. Kills come when an isolate keeps going over 10 ms (the every-minute job until 8e0ca93, sustained test load). Now: 0 user-request kills in 32 h, 0 cron kills since the split (16067ef). No code change: none removes the Free plan's limit. Owner decides: accept the limitation for the small Devnet group, or Paid. History of steps 1–4 below |
| BUG-003 | Low (test) | E2E | Wallet-picker test hard-coded `localhost` in the MetaMask link | FIXED on branch (test only) |
| BUG-004 | Low (test) | E2E | Motion test failed in WebKit dev mode (Strict Mode left sections hidden) | FIXED and deployed (facfec4) |
| BUG-005 | Medium | Token Creator | Tab closed after the wallet signs → token and fee on chain, but no My Tokens entry or receipt; no recovery | FIXED (c9292b3), deployed 2026-12-17 (d95e9cb); verified on the production Worker (Devnet, QA wallet) 2026-12-17; real Phantom check pending — see BUG_REGISTER |
| BUG-006 | Low (test) | Evidence CI | `devnet-evidence` executor mode seeds a 0.3 SOL pool; the 0.5 SOL liquidity screen correctly skips the buy | FIXED (51d2684), verified on Devnet (run 50083086010); see BUG_REGISTER |
| BUG-007 | Low | i18n | Key `curves.create.fees` missing in all 6 locales; the curve wizard shows the raw key (also `common.description`) | FIXED (1f3646c), deployed 2026-12-17 (d95e9cb) |
| BUG-008 | Medium (side effect of BUG-002) | Server cache | When a request is killed for CPU, other requests waiting on its shared in-flight promise fail with HTTP 500 | FIXED (89b9490), deployed 2026-12-17 (d95e9cb) — not verified in production |
| BUG-009 | P1 (operations) | Backups | Daily encrypted database backup has never succeeded: `BACKUP_PASSPHRASE` secret not set (5 of 5 runs) | FIXED: secret set; comparison-order bug fixed (fefa442 / 27d920d, deployed 2026-12-17); backups and restore drill passed; **first scheduled run observed 2026-12-18** (run 50254711856, 64 tables, 721 rows, started 08:12 UTC for a 02:17 schedule) |
| BUG-010 | P3 | Launchpad auth | RESTRICTED accounts could still edit, submit, launch and attach sales to projects | FIXED (7a6bc01), deployed 2026-12-17 (d95e9cb) |
| BUG-011 | P3 | Finance | Fee reconciliation reported RPC errors as missing receipts (false security audit entries) | FIXED (6e23180), deployed 2026-12-17 (d95e9cb) |
| BUG-013 | P4 | Web push | A failed VAPID key import stayed cached for the life of the instance | FIXED (730b466), deployed 2026-12-17 (d95e9cb) |
| BUG-014 | P3 | Launchpad | Launch edit on an approved project could stay public without review (swallowed error) | FIXED (71efe46), deployed 2026-12-17 (d95e9cb) |
| BUG-015 | P4 | Token Creator | One fee payment can be counted for two creations in a hand-built transaction; second one stuck | FIXED (6b053a3), deployed 2026-12-17 (d95e9cb) |
| BUG-016 | P4 | Jobs / alerts | Four failures silently ignored (cron curve sync, sale mirror, two alerts) | FIXED (2133b11), deployed 2026-12-17 (d95e9cb) |
| BUG-017 | P3 | Token Creator | A failed creation check could overwrite another user's transaction record (signature taken from the client) | FIXED (6b053a3), deployed 2026-12-17 (d95e9cb) |
| BUG-018 | P4 | Transaction Center | Every recorded token creation was listed twice | FIXED (d4ee1c3), deployed 2026-12-17 (d95e9cb) |
| BUG-019 | P4 | Market data | Jupiter's free tier answers 429, the API answers 502; a failed search then showed "No results" and error cards showed raw English | Cause external (provider rate limit); rate reduced by the 429 retry (deployed ba7b6e9): 0 × 502 in real traffic since, low volume. Display **FIXED (deployed)** `03a8fbf`, 2026-12-19 04:41 UTC (owner-approved); 4 e2e tests fail on the old code and pass on the live site. Trade token picker follow-up (Mainnet only) **FIXED (branch)** `claude/token-picker-errors` (691f9a8), not deployed (BUG_REGISTER) |
| BUG-020 | P3 (operations) | Monitoring | GitHub starts scheduled workflows hours late or drops them: uptime monitor 19 of about 806 runs since 12-10; backup 5.9–19.4 h late | Cause confirmed: GitHub's scheduler (BUG_REGISTER). No user-facing impact (user jobs run on Cloudflare Cron Triggers, on time). Guard test merged and deployed with the 2026-12-19 release (`6c255d2`). External monitor is an owner decision |
| BUG-021 | P4 | Wallet balance | A failed balance read was never retried: presets and balance stayed off until reload | **FIXED (deployed)** 8e0c1b5, live in 4702bd0 on 2026-12-18 (owner-approved); old code fails the new e2e test 12/12 (BUG_REGISTER) |
| BUG-022 | **P0** | Database | Production database down since 2026-12-22 about 02:45 UTC: Neon Free monthly compute used up by jobs that queried it every minute | **OPEN in production.** Cause confirmed. Fix `d76bbce` on `claude/master-overhaul`: implemented and tested, not deployed (BUG_REGISTER) |

Engineering audit of 2026-12-17 (full register with P0–P4 severities, causes and evidence):
[BUG_REGISTER.md](BUG_REGISTER.md), [COMPREHENSIVE_ENGINEERING_AUDIT.md](COMPREHENSIVE_ENGINEERING_AUDIT.md).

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
- **Deployed (2026-12-16 ~23:10 UTC, owner approved):** only commit 8e0ca93 (BUG-002 code, its tests, this tracker) was
  fast-forwarded onto `claude/ozran-build`; no migration. Deploy run 49927652531 succeeded, including checks and the
  post-deploy smoke test; live `/api/health` build `8e0ca9331887`. Browser matrix on 8e0ca93: success. Rollback plan
  kept ready: revert 8e0ca93 (code only, no schema change) → redeploys 1f0e296's code.
- **Production before/after** (same read-only load from QA, 300 s, 8 routes ~1.5 req/s plus bursts of 8 concurrent DB
  requests; Cloudflare CPU from `wrangler tail` via the diagnostics workflow, aggregates only):

  | | Before (1f0e296) | After (8e0ca93) |
  |---|---|---|
  | QA requests answered 1102 | 194 / 444 (43.7%) | 0 / 445 |
  | Tail: `fetch:exceededCpu` | 94 of 178 fetches | 0 of 186 |
  | Tail exceptions "exceeded CPU" | 159 | 0 |
  | CPU p50 / p90, `/api/projects` | 12 / 359 ms | 11 / 21 ms |
  | CPU p50 / p90, `/api/governance` | 10 / 191 ms | 10 / 14 ms |
  | CPU p50 / p90, `/api/health` | 10 / 84 ms | 7 / 11 ms |
  | CPU p50 / p90, `/fa/roadmap` | 10 / 18 ms | 11 / 13 ms |

  Diagnostics runs: before 49926634737, after 49929148919. Also after deploy: SIWS sign-in script 16/16 and Phase G
  security script 23/23 on the live site with 0 retries (earlier run: 69 retries); 3 × 30 concurrent `/api/projects`
  all 200; `/api/status` all checks operational (database, storage, rpcDevnet, rpcMainnet, Jupiter, DexScreener,
  CoinGecko, copy executor); live Devnet scanner returns the evidence mint correctly.
- **Why not closed:** many requests still use ~10–16 ms CPU (87 of 190 tail events were over 10 ms but not stopped;
  the Free plan tolerates short overruns). Rare cold starts reach 400–600 ms. Heavier or different traffic could bring
  1102 back. Keep sampling (diagnostics workflow) over the next days; Workers Paid remains the fallback.
- **Options if still over the limit after deploy:** Workers Paid plan (USD 5/month) — owner decision.
- **Impact:** intermittent 503s on any page or API call, including sign-in and writes. Users see Cloudflare's error page.

### BUG-002 reopened (2026-12-17, Public Beta Readiness)
Live build is still 8e0ca9331887 (no deploy since). Only read-only probes and the QA wallets were used.

| Sample (QA traffic only) | Result | Tail run |
|---|---|---|
| One user, a page every 3 s (curve, token, `/app/create`) | 3–5 of 12 answered 1102 per page | — |
| Mixed load 300 s (`load2`: dynamic pages + curve API) | 247 / 507 = 48.7% 1102, plus 500s | 49972001516: `exceededCpu` 106 of 219 |
| Mixed load 150 s | 24.1% 1102 | 49972892312: `exceededCpu` 41 |
| 6 concurrent × 25 rounds | 200: 122, 500: 3, 1102: 25 | — |
| **Idle site: only `/api/health` once every 5 s** | **15 of 30 answered 503 (1102)** | 49976486521: 13 of 25 `exceededCpu`; CPU p50 10 ms, max 15 ms |

- `/api/health` without `?ready` makes no database, RPC or network call, so its ~10 ms is the fixed cost of the
  framework per request (Next.js routing, middleware, OpenNext). The 10 ms Free-plan limit cannot be met with margin.
- The 0 / 445 result right after the deploy did not last: the Free plan tolerates short overruns and then enforces.
- Cold starts after a killed isolate reach p90 50–322 ms, max 843 ms, so one 1102 makes the next requests likelier to fail.
- **User impact seen in QA:** sign-in challenge answered 1102 five times in a row; a curve page answered 1102 five times
  in a row; the sell buttons stayed disabled because the browser's balance read (`/api/rpc/devnet`, same Worker) failed.
- **Recommended fix:** Workers Paid plan (USD 5/month, CPU limit configurable up to 30 s) — a purchase, owner decision.
  Code-side CPU reduction (dropping middleware work, smaller bundle) is large and its result uncertain.

### BUG-002 code-side CPU reduction (2026-12-17, branch `claude/live-qa`, NOT deployed)
The owner declined the paid plan and asked for code-side reduction. Measured locally in `wrangler dev` (workerd), so the
numbers are relative only: local profiles include the dev facade, local asset serving and outbound TLS, which are not
billed the same way on Cloudflare. Production effect must be measured after an approved deploy
(`production-diagnostics.yml`).

- **Step 1 (f79febb), API routes:** middleware no longer runs for `/api/*` (request id and malformed-path check moved
  to `worker.ts` and `route()`); Devnet RPC proxy answered in the Worker without Next.js (same origin check, limits,
  allow-list; `sendTransaction`/`getProgramAccounts` still go through Next); route definitions and matchers memoised.
  Process CPU, min of 3: `/api/health` 7.47 → 5.93 ms, `/api/health?ready=1` 6.87 → 4.80, `/api/rpc/devnet`
  14.50 → 8.17, `/api/projects` 13.13 → 12.53.
- **Step 2, prerendered pages:** `scripts/cf-pages-fastpath.mjs` copies the 384 prerendered (never-revalidated) pages to
  static assets at build time; `worker.ts` answers a plain full-page GET for them from assets without starting
  Next.js. Any query string, router/RSC header, or a default-locale page without the `NEXT_LOCALE=en` cookie (locale
  detection) goes through Next.js as before. Parity: 384/384 pages byte-identical in body, status and headers to the
  normal path. OpenNext's ETag hash memoised per body.
  Locally a bare `ASSETS.fetch` pass-through with no logic costs the same 12–15 ms as the fast page, so local numbers
  cannot show the gain; what is removed is all Next.js/React work (routing, cache JSON parse, string escaping, buffer
  copies) — `escapeString`, `Buffer.fromString` and `runWithCloudflareRequestContext` disappear from the profile.
- Regression found and fixed during step 2: `assertSameOrigin` read `req.nextUrl` even without an Origin header
  (`tests/integration/wallet-challenge-limit.db.test.ts`); it is now read only when needed, as before step 1.
- Tests: 115 files, 632 passed, 1 skipped; `tsc` and eslint clean.
- **Deployed (2026-12-17 ~07:00 UTC, owner approved):** only steps 1–2 were cherry-picked onto `claude/ozran-build`
  (commits fd131d8, 99ba662; docs and roadmap statuses not included). Deploy run 49995722516 success, smoke test passed,
  browser matrix and security scans green. Live build `99ba66227f15`, `mainnetEnabled: false`. Rollback target: 8e0ca93.
- **Live checks after deploy:** prerendered pages served with `x-opennext-cache: HIT` and CSP; query string, RSC request
  and `NEXT_LOCALE=fa` cookie (307 to `/fa/roadmap`) take the normal path; cross-origin RPC 403; same-origin `getSlot` OK.
- **Production CPU, same traffic mix (10 routes, one request per 1.5 s, ~170 s, `wrangler tail` aggregates):**

| Route | Before (run 49995105451) p50 / max | After, fresh deploy (49996962215) | After, warm (49997557175) |
|---|---|---|---|
| All requests over 10 ms | 86 / 104 | 36 / 102 | 28 / 104 |
| `/api/health` | 16 / 33 | 12 / 255 | 8 / 17 |
| `/fa/roadmap` | 14 / 21 | 0 / 1 | 0 / 1 |
| `/fa` | 14 / 18 | 0 / 1 | — |
| `/ru` | 17 / 20 | 0 / 1 | — |
| `/fa/app/market` | 20 / 29 | 0 / 0 | 0 / 1 |
| `/fa/app/launchpad` | 22 / 35 | 0 / 1 | 0 / 0 |
| `/api/projects` | 14 / 26 | 52 / 382 | 13 / 319 |
| `/api/status` | 137 / 180 | 113 / 600 | 18 / 77 |

  No 1102 in any of the three runs (the "before" run also had none at this light load, so the 1102 rate itself is not
  yet compared). Prerendered pages now cost ~0–1 ms. Remaining risk: API routes and dynamic pages still run Next.js;
  an isolate that serves mostly fast pages starts Next.js cold on its first API request (seen as single 255–600 ms
  outliers). **Status: improved, not declared fixed** — needs longer monitoring under real traffic.
- **Dynamic pages measured live (run 50001390435, curve/token pages + their APIs):** curve page p50 56 ms (max 301),
  token page p50 53 ms (max 539), curve API p50 25 ms, `/api/me` 9 ms, RPC proxy 1 ms. No 1102 in that run either.
- **Step 3 (branch `claude/live-qa`, NOT deployed), page shells:** seven pages under a dynamic segment render nothing
  from their parameter on the server (curve, creator profile, project, market token, token manager, vault, receipt):
  they hand it to a client component that loads the data in the browser. Each is now prerendered once per locale with
  a placeholder (`src/lib/page-shell.ts`); the Worker serves that HTML with the placeholder replaced by the real value,
  only for plain values (`[A-Za-z0-9_-]{1,96}`), never for a static route beside the page (from the build's route
  manifest) or a value the page handles itself (`/app/tokens/create|new` redirect, listed once in `SHELL_RESERVED`).
  Headers are the app's dynamic-page headers (`no-store`, no ETag) as before.
  - Side effect in Next.js: with `generateStaticParams`, other values of these segments render on demand with ISR
    headers (`s-maxage`, ETag) instead of `no-store`; output is the same (OpenNext's static-assets cache is read-only).
  - Checks: the visible page in Chromium is identical to the Next.js render for all seven pages (6 locales), no
    hydration errors, client navigation away and back works; the HTML differs only in Next's internal segment hints
    (`"h":512` prerendered vs `160` on demand) and RSC row numbers. 426/426 static pages still byte-identical;
    redirects for `/app/tokens/create|new` kept. Unit test `tests/unit/edge-fast-pages.test.ts`.
  - Local CPU (process): curve page 89.5 → 27.0 ms (min of 3).
- **Step 3 deployed and ROLLED BACK (2026-12-17, owner approved the deploy):** d95bb93 live 08:09 UTC (run 50006111769,
  smoke test, browser matrix green). Same dynamic traffic mix as run 50001390435:

| Route (p50 / max ms CPU) | Step 2 (50001390435) | Step 3 (50008444735) |
|---|---|---|
| Curve page | 56 / 301 | 5 / 14 |
| Token page | 53 / 539 | 7 / 10 |
| Curve API | 25 / 155 | 24 / 557 |
| `/api/projects` | 16 / 266 | 23 / 464 |
| `exceededCpu` (1102) | 0 of 130 | 7 of 102, all on the curve API |

  - New error with step 3: `/api/me` answered HTTP 500 `(0 , i2.f) is not a function` on 6 of 60 requests even with no
    other traffic (and 3 of 30 just after the load). Not reproducible locally (40/40 and first-request tests fine).
  - Rolled back at ~08:25 UTC: f75e718 (revert, code identical to 99ba662), run 50009865020. Afterwards `/api/me`
    60/60 fine; then the same dynamic mix again on step 2: 96 requests without 1102 or 500, `/api/me` 60/60 fine.
  - **Reading:** with the shells, a fresh isolate often meets its first Next.js request on an API route, which then
    pays Next.js's cold start (lazy loading of the server and route chunks, hundreds of ms) and is killed for CPU.
    A request killed while modules are being evaluated seems to leave the isolate with half-initialised modules, so
    later requests in that isolate fail ("is not a function") until it is recycled. Pages served by Next.js used to
    take that hit (and failed visibly instead). Step 3 stays on `claude/live-qa` only; it must not be redeployed
    until Next.js's cold start is moved out of request time (e.g. initialised at Worker startup) or otherwise solved.
- **Step 4 (branch `claude/live-qa`, NOT deployed), Next.js warm-up at Worker startup:**
  - Cause of "x is not a function": the bundle's lazy module wrappers mark a module initialised *before* running its
    body, so a request killed for CPU in the middle of loading a module leaves it half-initialised for the isolate's
    lifetime. A request killed while Prisma loads its query compiler can likewise leave a promise that later requests
    await from another request ("promise created by a request that has since ended", seen on the curve API).
  - `worker.ts` now sends five GETs through Next.js at global scope while the Worker starts (`/api/health`, `/api/me`,
    the curve list, a curve, `/api/projects`), carrying `WORKER_WARMUP_REQUEST_ID`. `route()` and `/api/health` answer
    those with an empty 204 without running the handler (global scope allows no I/O, timers, random values or
    streams); `/api/health` also runs `db.$connect()`, which loads Prisma's compiler and schema without connecting
    (the adapter connects on a request's first query). Failures are logged and ignored. Unit test
    `tests/unit/worker-warmup.test.ts`.
  - Dead ends: reading the response body and `OPTIONS` requests are refused at global scope (streams).
  - Local CPU of the first request in a fresh isolate: `/api/me` 162 → 10 ms, curve list 225 → 97 ms,
    `/api/projects` 136 → 61 ms, curve page (shell) 406 → 5.5 ms. What remains for database routes is Prisma
    compiling each query (no plan cache) and the first connection.
  - Startup cost: locally +600–800 ms of process CPU (dev bundle). Production startup is 16–39 ms today (wrangler
    deploy output); Cloudflare refuses an upload whose startup exceeds its limit, so an over-budget build fails to
    deploy instead of going live. Check the reported "Worker Startup Time" after deploying.
  - Regression checks with steps 3 + 4: 426/426 static pages identical, shell pages same visible content without
    hydration errors in Chromium, RPC origin check and `/app/tokens/create` redirect unchanged; 641 tests pass.
  - Hardening before deploy (bef9785): the warm-up 204 needs a flag that `worker.ts` sets only while its global scope
    runs (before the Worker can receive a request); the reserved id is never accepted from a client; `/api/health`
    reports the isolate's warm-up outcome (`"warmup":"5/5"`). Before this, any client sending
    `x-request-id: worker-startup-warmup` got the empty 204.
- **Steps 3 + 4 deployed and ROLLED BACK (2026-12-17, owner approved as a controlled experiment):**
  - Before: f75e718 = Cloudflare version `83d8bc2f`. Deployed 80c24d5 (= 1c54712 + 20daa71 + bef9785, code only) as
    version `07cd8ea7`, run 50021093248, live 09:37:50 UTC. **Worker Startup Time 275 ms** (was 16–24 ms; Cloudflare's
    startup limit is 1 s). Every isolate that answered reported `warmup 5/5`.
  - Same protocol before and after (scratchpad `prodcheck.cjs`: `/api/me` ×60 incl. 4 parallel bursts of 10, the five
    warmed routes ×6, 8 database routes ×3, 11 pages ×2, reserved-id probe, wallet sign-in with a throwaway key and
    four signed-in routes, sign-out, cross-origin check; then `mix2.sh` for 300–320 s). Cloudflare tail per version
    (runs 50019553723 before, 50021611308 across the deploy):

| | f75e718 (before) | steps 3+4 (`07cd8ea7`) |
|---|---|---|
| First `/api/me` in a fresh isolate (CPU) | 173 ms, 158 ms | 3–12 ms |
| `/api/me` CPU p50 / p90 / max | 7 / 149 / 320 | 5 / 11 / 26 |
| Curve API p50 / p90 / max | 28 / 360 / 540 | 22 / 89 / 155 |
| Curve list API p50 / p90 / max | 29 / 245 / 320 | 17 / 42 / 140 |
| `/api/projects` p50 / p90 / max | 15 / 36 / 502 | 13 / 64 / 94 |
| Curve page p50 / max | 82 / 687 | 5 / 228 |
| Token page p50 / max | 63 / 486 | 5 / 9 |
| `exceededCpu` (1102), tail | 0 of 400 events (two windows) | **18 of 743** |
| 1102 seen by the client, `mix2.sh` | 0 of 182 | **4 of 174** |
| `prodcheck.cjs` (137 requests each) | 0 × 1102, 0 × 5xx | 0 × 1102, 0 × 5xx (twice) |
| `/api/me` ×60 | 60/60 | 60/60, then 59/60 (one 401 with an empty body) |
| Wallet sign-in, signed-in routes, sign-out, CSRF 403 | OK | OK (twice) |
| Reserved warm-up id from a client | (no warm-up code) | normal answer, fresh request id |

  - Also seen: a Chromium check of the seven shell pages found `/ru/app/market/solana?_cmp=1` (the Next.js path, also
    used by client navigation) answering 503/1102 and the shell's client fetch showing "unexpected response"; on
    the Next.js path of shell routes OpenNext logs `Failed to set to read-only cache` (ISR write to the read-only
    static-assets cache) and the creator page took 392 ms CPU (p50, 6 requests).
  - **Rolled back** at 09:44:51 (owner's rule: a significant increase in 1102): 8942f77 (code identical to f75e718),
    version `ce9a5220`, run 50023749723, live 09:50:40, startup 24 ms.
  - **After the rollback (same old code, tail run 50024745110):** CPU back to the old level (`/api/me` p90 37 / max
    235, curve page p50 44, token page p50 46). First check: 137 requests without 1102 or 5xx, `/api/me` 60/60,
    sign-in and signed-in routes fine; `mix2.sh` 0 of 172. The second check, ~6 minutes later, hit a burst of **seven
    1102s within one minute** (five dynamic pages, the wallet challenge and sign-out); the tail recorded only two of
    them (`exceededCpu` at 26 ms and at 10 ms CPU), so the tail can miss killed requests.
  - **Reading:** the warm-up does what it was built for (no fresh-isolate penalty, no "is not a function", far lower
    per-request CPU). The 1102 increase seen on 07cd8ea7 cannot be pinned on steps 3+4: the old code, which had passed
    0 of 400 after a quiet period, produced its own 1102 burst after ~25 minutes of continuous test traffic, and the
    07cd8ea7 window also carried extra load (the Chromium check and its link prefetches). On the Free plan, requests
    far above 10 ms usually pass and requests at 10–26 ms are sometimes killed, which looks like a CPU allowance that
    is used up by sustained load and then enforced in bursts. Version comparisons taken minutes apart under different
    cumulative load are therefore not reliable. A fair comparison needs both versions live at the same time on the
    same traffic (Cloudflare gradual deployment, e.g. 50/50, with the tail split per version), or long quiet gaps.
  - Side findings: on the Next.js path of the seven shell routes OpenNext logs `Failed to set to read-only cache`
    (harmless, noisy); one `/api/me` answered 401 with an empty body on 07cd8ea7 (likely killed after the headers).
  - BUG-002 and BUG-008 stay OPEN.

## BUG-005 — token created on chain but not recorded when the tab closes
- **Reproduce:** Token Creator → sign in the wallet → close the tab before the page shows "created".
- **Observed:** tokens QAB1 (`DUq8wJAN…`) and QAB2 (`CVpPfiAZ…`) were confirmed on chain with the 0.05 SOL fee, but the
  creation stayed `prepared` with no signature until QA posted the same submit call the page makes.
- **Cause:** `create-wizard.tsx` submits the signature only in the same page session; nothing is saved to retry later.
- **Fix (c9292b3, deployed 2026-12-17 in d95e9cb):** the mint is sent at prepare; the page keeps `{creationId, mint, signature}` in local
  storage and re-submits on the next visit; the monitor job also finds the mint's transaction on chain by itself and
  records it through the same on-chain verification. Details and limits in [BUG_REGISTER.md](BUG_REGISTER.md).
- Also seen: the Transaction Center listed two entries for one creation → BUG-018, fixed on branch (d4ee1c3).

## BUG-006 — executor evidence script below the safety screens
- Run 49968342843: the buy was SKIPPED with `lowLiquidity` — the script's pool holds 0.3 SOL, the Devnet screen needs
  0.5 SOL (`SCREEN_DEFAULTS`) and 10 minutes of pool age. The screen works as designed; the script is stale.

## BUG-007 — missing translation key
- `src/components/launchpad/curves/curve-create.tsx` calls `t("fees")` in namespace `curves.create`; the key exists in
  no locale. The i18n checker compares locales with English only, so it does not catch keys used in code.

## BUG-008 — shared in-flight promise across requests
- `src/lib/market/cache.ts` `cached()` shares one in-flight promise between requests in an isolate. If the request that
  created it is stopped (1102), others fail with "This promise was created by a request that has since ended" → 500
  (seen on `/api/launchpad/curves/<address>` in tail 49972892312). Disappears with BUG-002; could also be hardened by
  scoping the in-flight map per request on Workers.
