# Bug tracker (live Devnet QA)

**Current status of every issue: [OPEN_ISSUES_REGISTER.md](OPEN_ISSUES_REGISTER.md).** This page keeps the history.

Started 2026-12-16. Each entry: reproduction, root cause, fix, regression test, status. Statuses: OPEN, FIXED (branch),
FIXED (deployed), WON'T FIX, NOT A BUG. "Deployed" only after the live Worker reports the fixing commit.

| ID | Severity | Area | Title | Status |
|---|---|---|---|---|
| BUG-001 | Critical | Server RPC | Every server-side Solana RPC call fails on Cloudflare Workers | **FIXED (deployed)** — owner-approved deploy of 1f0e296, 2026-12-16 ~22:30 UTC |
| BUG-002 | P1 | Hosting | Requests fail with Cloudflare error 1102 (CPU limit) | Code fixes deployed; **the Free plan's limit remains**. 0 stopped requests in the 10 h to 2026-12-24 09:21 UTC, at very low traffic ([FINAL_RELEASE_VERIFICATION.md](FINAL_RELEASE_VERIFICATION.md) section 5) |
| BUG-003 | Low (test) | E2E | Wallet-picker test hard-coded `localhost` in the MetaMask link | FIXED on branch (test only) |
| BUG-004 | Low (test) | E2E | Motion test failed in WebKit dev mode (Strict Mode left sections hidden) | FIXED and deployed (facfec4) |
| BUG-005 to BUG-021 | - | - | Found in the audit of 2026-12-17 and after | `BUG_REGISTER.md` on the branch `claude/stability-validation`. Still open: BUG-019 (market data limit), BUG-020 (late GitHub schedules) |
| BUG-022 | P0, now P1 | Database | Production database out of its monthly allowance, 12-22 to 12-23 | Recovered and fix deployed 2026-12-23; size limited to 0.25 CU 2026-12-24; **compute hours not known** ([DATABASE_SLEEP.md](DATABASE_SLEEP.md)) |
| BUG-023 | P1 | Interface | One late file that cannot be downloaded replaced the whole site with an error page | **FIXED (deployed)** cfd40fb, 2026-12-23 |
| BUG-024 | P3 | Languages | An `/en/...` link opens in the visitor's earlier language while the service worker (`public/sw.js`) is active | **FIXED (deployed)** f81eb8e, 2026-12-24. Reproduced on the live site 2026-12-23; regression test in `tests/e2e/pwa.spec.ts` |
| BUG-025 | P1 | Sign-in | Phantom on a real iPhone connects, then answers the sign-in signature with -32603 | **FIXED (deployed)** f81eb8e, 2026-12-24; one successful sign-in on the owner's iPhone. Android not tested |
| BUG-026 | P2 | Interface | After a page's files fail to download once, "Try again" never recovers | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-027 | P3 | Hosting | Safari sends about 10 security reports per page, half of all requests of an iPhone visit | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-028 | P2 | Monitoring | A Telegram alert is lost when its single attempt meets a network error | **FIXED (live on GitHub)** 97fe699, 2026-12-24 09:43 UTC; no site deploy |
| BUG-029 | P2 | Pages | After a deploy, a returning Chrome visitor can get a page of the release before, without its files | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-030 | P2 | Sign-in | One lost request makes a signed-in person look signed out until the page is loaded again | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-031 | P2 | All live pages | One failed background refresh replaces a working page (a half-filled trade form too) with an error box | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-032 | P2 | Settings, security, copy trading | Some buttons fail without a word; some lists say "none" or load for ever when their data did not arrive | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-033 | P3 | API | Unreadable characters in an address, or two equal first requests at once, answer "server error" (500) | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-034 | P4 | API | Many requests at the same moment can pass a "how many" limit by a few (29 followed wallets instead of 25) | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-035 | P4 | Languages | "Default" and "Wallet" were English in every language on the settings and profile pages | FIXED and DEPLOYED (`d277ac3`, 2026-12-24 17:32 UTC) |
| BUG-036 | P2 | API on Cloudflare | Several requests of a signed-in page at the same moment answer 500 | FIXED and DEPLOYED (`0c4dd2b`, 2026-12-25 00:29 UTC); effect on the live site not yet measured |
| BUG-037 | P2 | Backups | One refused image download could lose the nightly backup | FIXED, on the live branch since 2026-12-25; real run passed |
| BUG-038 | P3 | Phones | Home, OZRN and community pages wider than a 320 px screen | FIXED and DEPLOYED (`0c4dd2b`, 2026-12-25 00:29 UTC), seen on the live site |
| BUG-039 | P2 | Sign-in | Phantom sign-in stops after the connection when the site was opened from the iPhone's home screen | Corrected on `claude/final-stabilization` (`8dd8dbb`): the app is signed in when it is opened again. Closed: live since 2026-12-25 08:22 UTC, confirmed on the owner's iPhone ([OPEN_ISSUES_REGISTER.md](OPEN_ISSUES_REGISTER.md)) |
| BUG-040 | P3 | Notifications | A news item reached nobody when an account was deleted at the same moment | Corrected (`0423b38`), live since 2026-12-25 08:22 UTC |
| BUG-041 | P3 | Deploys | A page saved before 2026-12-24 opens once without its files after a deploy (tail of BUG-029) | Cause live since d277ac3; extra safeguard live since 2026-12-25 10:36 UTC ([OPEN_ISSUES_REGISTER.md](OPEN_ISSUES_REGISTER.md)) |
| BUG-042 | P2 | Accounts | Removing all wallets in the same instant left an account without any way to sign in | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-043 | P2 | Launchpad | A decision about a project could meet a text that had changed meanwhile | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-044 | P3 | Launchpad | A sale plan saved twice at once became two plans | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-045 | P3 | Admin | Recovery codes used in the same instant | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-046 | P4 | Admin | Two Super Admins could remove each other in the same instant | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-047 | P4 | Pages | The API guide was wider than a small phone | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-048 | P4 | API | Changing something that is deleted in the same instant answered 500 | Corrected, live since 2026-12-26 (`3f7084e`) |
| BUG-049 | P2 | Wallet, all pages | Signed in through the Phantom app, a phone showed the balance in the portfolio and "Connect wallet" everywhere else | Corrected, live since 2026-12-26 (`fb7fee3`) |
| BUG-050 | P3 | Vaults | The overview counted no vaults while the vault page listed one (member wallet linked later) | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-051 | P3 | Overview | An account with several wallets saw one wallet's balance next to a portfolio that adds them all up, without a word about it | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-052 | P3 | Transactions | Failed or refused transactions showed internal codes such as WALLET_REQUIRED, in English | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-053 | P3 | Trade history, Creator Studio | Amounts of known tokens were shown in base units | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-054 | P3 | Trade orders, all languages | Limit and DCA orders gave no way to cancel when no wallet was connected in the browser; order states, some labels and digits stayed English | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-055 | P2 | Launchpad sale (Devnet) | When the contribution could not be read, the page looked as if the visitor had not taken part, without claim or refund | Corrected, live since 2026-12-26 (`3a5a012`) |
| BUG-056 | P3 | Launchpad, list of sales (Devnet) | The list of sales made one network call plus six per sale. With nine sales that is 55, above the 50 calls a Worker on the Free plan may make in one request: the last two sales had no grade, and an unreadable vault counted as an empty one | Corrected, live since 2026-12-26 (`6c57a80`) |
| BUG-058 | P1 | Vaults (Devnet; the same code would serve Mainnet) | A transfer accepted a recipient that is not a wallet: the token's own address, a program, a token account, the multisig account. What is sent there cannot be moved again | Corrected, live since 2026-12-26 (`6c57a80`) |
| BUG-059 | P3 | Wallet menu, copy buttons | "Copy address" reported success even when the browser refused, and then showed the button's own text instead of "Copied" | Corrected, live since 2026-12-26 (`6c57a80`) |
| BUG-057 | P3 | Site header, 640 to 1440 px | The button that opens the app stood partly outside the screen; then X and Telegram were missing between 1024 and 1279 px | Corrected, live since 2026-12-26 (`cb47b7b`) |
| BUG-060 | P3 | Persian and Arabic pages, phone tab bar | `$OZRN` read as `OZRN$`; some figures in Latin digits; text showed through the bottom bar | Corrected, live since 2026-12-26 (`cb47b7b`) |
| TEST-5 | P3 | Unit and database tests | 1 failure in 10 full runs on 2026-12-26; the name of the test was not kept, and it did not come back | Open, watched |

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

## BUG-025 — sign-in with the Phantom app fails on a real iPhone
- **Found:** 2026-12-24 03:35 UTC, by the owner on iPhone Safari, two attempts. Earlier phone tests used a simulated Phantom
  that signed anything, so they passed.
- **Evidence:** production logs
  ([run 51502591500](https://github.com/shahrozrzm/OZRAN/actions/runs/51502591500)): both times Phantom accepted the
  connection, the server created the challenge (200), and Phantom answered `signMessage` with
  `errorCode=-32603 "Unexpected error"` after 3 to 5 seconds. The page then offered only "Start again".
- **Cause: very likely the Devnet request** (see "Confirmed" below); Phantom's own reason is not visible. Phantom documents -32603 as a failure inside Phantom and gives no detail. Two things in our
  request are suspects: the connection asked for `cluster=devnet`, and the message is a Sign-In-With-Solana text sent as a
  plain message. No Phantom app can run in the test environment.
- **Change:**
  1. The connection asks for Phantom's default cluster. Signing in belongs to no network. No transaction uses this link.
  2. If Phantom still fails, the page says so with the code and offers Phantom's own `signIn` request, then opening OZRAN
     inside Phantom. Other failures except a refusal offer the last one too.
  3. Browser extension and in-app browser: on the same internal error the site tries the wallet's `signIn`. The answer
     counts only if the wallet signed exactly the server's text with the same account.
- **Not changed:** the message, nonce, expiry and server checks. A plainer message was rejected as a fix: with the standard
  text Phantom can warn when another site asks for the signature.
- **Tests:** the simulated Phantom now fails as the real one did. `tests/unit/phantom-signin.test.ts` and four browser
  tests in `tests/e2e/wallets.spec.ts`. The browser tests for BUG-024 and BUG-025 fail on the live version (cfd40fb).
- **Deployed:** 2026-12-24 04:57 UTC with the owner's approval ([run 51512186978](https://github.com/shahrozrzm/OZRAN/actions/runs/51512186978)).
- **Confirmed:** 2026-12-24 05:52 UTC. The owner signed in from the same kind of browser (iPhone Safari). Logs
  ([run 51521485293](https://github.com/shahrozrzm/OZRAN/actions/runs/51521485293)): connect, challenge 200, signature without an error code, verify 200. The first way
  worked, so the message text was not the cause. That request changed in two ways: no Devnet, and `app_url` on the signature
  request. Which of the two mattered was not tested separately.
- **Not seen on a real phone:** the fallback buttons (not needed), Android, and other wallets.

## BUG-026 — "Try again" does not recover from a file that failed to download
- **Found:** 2026-12-24, by checking what an open tab does after a release.
- **Reproduce:** open `/en/app`, make files that are not loaded yet answer 404, open Trade: "Something went wrong". Restore
  the files and press "Try again": the same page again. The browser remembers the failed file until a full page load.
- **Who meets it:** a visitor on a weak connection. **Not** the ordinary open tab after a release: the previous and the
  current release were run behind one address and switched while pages were open. Eight menu links loaded the new version by
  themselves, 0 missing files.
- **Fix:** for this kind of error the page loads itself again once (at most once a minute, not offline), and the button does a
  full load. The text says it is a network error. Other errors are unchanged.
- **Tests:** two in `tests/e2e/weak-connection.spec.ts`; both fail on f81eb8e.

## BUG-027 — security reports from Safari use up requests
- **Evidence:** the owner's iPhone visit of 2026-12-24 05:51 UTC: 28 of 54 requests were `/api/csp-report`, 8 of them
  refused by our own limit ([run 51521485293](https://github.com/shahrozrzm/OZRAN/actions/runs/51521485293)). The Free plan
  allows a limited number of requests a day.
- **Cause:** the report-only policy (`CSP_PLAN.md`, option A). Next.js loads its own files in a way that policy reports, and
  Safari sends each report as its own request.
- **Fix:** only Chromium browsers get the report-only header. **The enforced policy is unchanged for everyone**; the
  report-only one never blocked anything.
- **Limit:** a problem that exists only in Safari would no longer be reported by this policy.
- **Tests:** `tests/unit/report-only-header.test.ts`. To confirm after a deploy: an iPhone visit without these requests.

## BUG-028 — a lost alert message
- **Found:** 2026-12-24 09:15 UTC, in a real test of the failure message: "Telegram: failed", while the next message arrived
  ([run 51553291653](https://github.com/shahrozrzm/OZRAN/actions/runs/51553291653)).
- **Cause:** one network error, kind unknown (12 of 12 later attempts connected). The defect is ours: a single attempt, and a
  green run when a recovery message is lost.
- **Fix:** three attempts for network errors and busy servers. A message that is still not delivered fails the run, so the next
  run tells the owner again. The error's name and code are shown, never its text (the address holds the token).
- **Tests:** two in `tests/unit/uptime-check.test.ts` fail on the live version. Real failure and recovery messages were sent with
  the fix ([run 51554392095](https://github.com/shahrozrzm/OZRAN/actions/runs/51554392095)).

## BUG-019 — update 2026-12-24
One real visitor met five 502 answers in three minutes on the live release (market list twice, chart once, trades twice; all
after our own second try). Severity raised from P4 to P2. The cause is still the free services' request limits.

## BUG-029 — a page of an earlier release after a deploy
- **Found:** 2026-12-24 in the live logs: at 08:49 and 09:19 UTC a desktop Chrome asked for 16 and then 20 script, style and font
  files that the live release does not have (404). The live pages themselves name only files that exist (30 of 30 checked).
- **Cause, reproduced in Chromium:** pages were sent with `stale-while-revalidate` for 30 days, which OpenNext adds. The site's
  service worker fetches pages with `fetch()`, and Chrome then answers from its own copy and asks the server only afterwards.
  Without the service worker it does not happen.
- **Effect:** the first page after a deploy can stay without style and buttons. Loading it again helps.
- **Fix:** pages are sent with `max-age=0, must-revalidate`. The browser always asks the server first.
- **Tests:** `tests/unit/page-cache.test.ts`; the headers of the built Worker, run locally; the same Chromium test with the new
  header shows the new page at once.
- **Limit:** copies made by the live release keep the old rule. The deploy that brings the fix can still show the fault once to
  people who visited before.

## BUG-030 — signed in, but the page asks to sign in
- **Found:** 2026-12-24, while looking for the reason why the notification bell's test passed only on its second try in WebKit
  ([run 51525273742](https://github.com/shahrozrzm/OZRAN/actions/runs/51525273742)).
- **Cause:** the page asks the server once who is signed in. Any failure, also a lost connection, counted as "signed out", and
  nothing asked again. The session itself was never lost: loading the page again helped.
- **Fix:** two more tries (after 0.5 and 2 seconds). Only an answer from the server signs the page out; if no answer comes, a
  person who was signed in stays so on screen, and a fresh page asks to sign in. The server still checks every request itself.
- **Tests:** two in `tests/e2e/weak-connection.spec.ts`. The first fails on the code before the fix.
- **The bell's test:** the reason of its one failure is **not proven**. It passed 45 of 45 times when repeated in WebKit
  ([run 51589111407](https://github.com/shahrozrzm/OZRAN/actions/runs/51589111407)), taking up to 36 seconds on the slow
  development server. A lost request (this bug) or that slowness fit the failure. The test now waits up to 40 seconds.

## BUG-031 to BUG-035 — bug hunt over the whole project, 2026-12-24
What was tried: 6,510 broken requests to every API route that does not call a market provider (local server); 56 pages signed
in (English, Arabic) and signed out (French) on the local server, and signed out in Persian on a phone screen (**live site, one page at a time,
only looking**); 46 pages with every data request broken in five ways; two users, one of whom tried 14 ways into the other's
things; simultaneous requests. No page of the live site failed, and no access to another person's data was found.

- **BUG-031.** The shared data loader (`src/lib/client/use-fetch.ts`) reported a failed refresh like a failed first load, and
  most pages then draw only the error. The curve page refreshes every 10 seconds, so one lost request took its trade form
  away. Now the data stays, a refresh the person asked for says that it failed, and the status page, which must not show old
  checks as the present, still turns to the error. The loader also kept the data of the previous network, token or wallet on
  screen until the new data came; now it shows it as loading (`src/lib/client/fetch-scope.ts`).
- **BUG-032.** Ending a session, making a wallet the default, pausing a followed wallet, untracking a wallet and "mark all as
  read" showed nothing when they failed; a setting that was not saved kept its new position. Token locks, curve trades,
  followed wallets, the profile's lists and the bell said "none", and automation, notification and trading settings loaded for
  ever. Each now shows the error, with a button to try again where it is a list.
- **BUG-033.** `%00` in an address reached PostgreSQL, which refuses it; the first "favourites" of a new account collided when
  asked for twice at once; a body of `null` to the automation route. Now 400, success and 400. Two equal new watchlists: one is
  made, the other is told (409). Firefox in GitHub's test run then met the same collision in another
  place: the first two visitors of a token's curve page, one of whom got the 409. A curve, a lock, a trade and the records
  written after a transaction are now written once more instead ([run 51606512283](https://github.com/shahrozrzm/OZRAN/actions/runs/51606512283)).
- **BUG-034.** The limit is counted before the row is written, so simultaneous requests are counted alike. Seen: 29 of 25
  followed wallets, 7 of 5 webhooks, 29 of 20 watchlists. Rate limits bound it. Changed on
  2026-12-25 together with BUG-042, which has the same cause and does harm: these steps now hold a lock on the person's row.
- **Tests:** `tests/e2e/failed-requests.spec.ts`, `tests/unit/fetch-scope.test.ts`,
  `tests/integration/request-refusals.db.test.ts`. On the code before the fixes, four of the five browser tests fail, and so
  does the database test; the fifth (status page) guards what was already right.
- **Not covered:** the wallet apps themselves, real iPhones and Android phones, signed-in use of the live site, and load.

## BUG-036 — simultaneous signed-in requests answer 500
- **Found:** 2026-12-24 on the local Cloudflare Worker, then in the live logs of the same day: `/api/me/summary` 2 of 10 and
  `/api/notifications` 1 of 36 answered 500; one was inside the Phantom app on the owner's iPhone at 10:11 UTC.
- **Reproduce:** the built Worker, 6 simultaneous signed-in requests: 101 of 150 failed on a warm Worker, and all of 10 fresh
  starts. The build of `f81eb8e` does the same: the fault is older than the present release.
- **Cause, proven:** one Prisma client serves every request of a Worker instance. Prisma collects equal reads (`findUnique`, and
  arrays of queries) of one moment in a single queue and sends them together, over the connection of whichever request came
  first. Workers does not let one request wait for another's connection: it reports "your Worker's code had hung".
  A first idea, that requests share the start of the client, was tested and was wrong (35 of 60 still failed).
- **Fix:** one queue per request (`src/lib/server/request-loader.ts`). Reads of one request are still joined.
- **After:** 0 of 150 warm, 0 of 180 on fresh starts; 240 of 240 with 4 users at once, none got another user's data.
- **Tests:** `tests/integration/request-loader.db.test.ts`; 2 of its 4 tests fail on the old code. One test fails if a new Prisma
  version moves the private field this depends on.
- **Not yet known:** the effect on the live site. Deployed `0c4dd2b`, 2026-12-25 00:29 UTC; signed-in visits in the logs will show it.

## BUG-037 — a refused image download could lose a backup
- **Found:** 2026-12-24. The registry refused GitHub's machines with "Data limit exceeded" in browser tests. The backup downloads
  its scratch database the same way, once, from one registry. No backup was lost to it so far.
- **Fix:** two registries, three rounds of tries. **Tests:** `tests/unit/workflow-guards.test.ts`; the script with 0, 3 and 9 refusals;
  real run 51679947747 (68 tables, 778 of 778 rows, decryption checked).

## BUG-038 — pages wider than a small phone
- **Found:** 2026-12-24, 18 pages at six widths. At 320 px, home, OZRN and community were 4 to 39 px too wide in all seven languages.
- **Cause:** a grid without a column limit grows with its longest text. **Fix:** `grid-cols-1` on the two grids.
- **Test:** `tests/e2e/redesign.spec.ts`, 35 pages; names 20 pages on the old build, none on the new one.

## BUG-049 — "Connect wallet" for a visitor whose balance the portfolio shows
- **Found:** 2026-12-26 by the owner, on the live site.
- **Reproduce:** sign in with a wallet that is not connected in this browser (Phantom app from a phone's own browser, or a
  second device), then open the pages. On the code of `3f7084e`, all 37 app pages without an id in their address said "Connect
  Wallet" in the header; the overview, locks and trade pages also said so in their content.
- **Cause:** two sources for "my wallet". The portfolio reads the wallets of the account; the other pages asked only the wallet
  library of the browser. The Phantom app signs the login and returns, so the browser never has a connected wallet.
- **Fix:** one source for reading, `src/components/shell/use-my-wallet.ts`: the wallet connected here, else the account's default
  wallet. Used by the overview, header, home page button, balances, limit and DCA orders, locks, curve positions, sale
  contribution, Devnet trade form, both copy trade bots, vaults and token management. Signing is unchanged: it still needs
  a wallet connected in this browser, and says so where the button is.
- **Same family:** on a phone, "Connect" sent a signed-in visitor through the Phantom sign-in again and back to the same page.
  It now offers to open the page inside the wallet app. A failed balance read showed the raw network error; it now retries, then
  shows a translated message with a retry button.
- **Tests:** `tests/e2e/account-wallet.spec.ts` (10).
- **Not covered:** a real iPhone, and the sale contribution, curve position, order cancel and bot panels with real data: these were read, not run.

## BUG-050 to BUG-055 — pages that disagree with each other or hide a failure
- **Found:** 2026-12-26, by looking for the family of BUG-049: two pages with different answers to the same question.
- **BUG-050:** The overview counted no vaults while the vault page listed one (member wallet linked later). *Evidence:* Integration test: count 0, list 1 on the former code. *Fix:* One query for the count, the list and the notifications, `src/lib/server/vaults.ts`.
- **BUG-051:** An account with several wallets saw one wallet's balance next to a portfolio that adds them all up, without a word about it. *Evidence:* Read in the code, then in the browser. *Fix:* The card says that it shows one of several wallets.
- **BUG-052:** Failed or refused transactions showed internal codes such as WALLET_REQUIRED, in English. *Evidence:* Unit test over every code thrown by the client. *Fix:* One translation place, `src/components/shell/use-tx-text.ts`, 7 languages.
- **BUG-053:** Amounts of known tokens were shown in base units. *Evidence:* Integration test. *Fix:* Symbol and decimals of tokens OZRAN knows are sent with the row.
- **BUG-054:** Limit and DCA orders gave no way to cancel when no wallet was connected in the browser; order states, some labels and digits stayed English. *Evidence:* Crawl of all pages in Persian. *Fix:* A connect button beside the orders; labels and digits follow the language.
- **BUG-055:** When the contribution could not be read, the page looked as if the visitor had not taken part, without claim or refund. *Evidence:* Browser test with a failing network. *Fix:* Bounded retries, then a message with a retry button; the same retries for the curve position and lock pages.
- **Tests:** `tests/e2e/consistency.spec.ts` (7), `tests/unit/tx-text.test.ts`, `tests/integration/vault-wallets.db.test.ts`,
  `tests/integration/tx-center-creator.db.test.ts`.
- **Checks of the same code:** types, lint, 7 languages, 1050 unit and database tests (1 skipped), 415 browser tests in Chromium.
  Browser matrix run 51910059463 on `009e8bc`: Safari engine 403 passed, 12 skipped; Firefox 370 passed, 6 skipped, 1 passed on the
  second try (`account-wallet.spec.ts`, opening `/app/launchpad/curves` ended with the browser's "unknown error"; cause not proven).
- **Not covered:** a real phone; a sale, orders and vaults with real chain data (the browser tests use prepared answers); reasons
  that the network gives in English inside a refused transaction are shown as they come.

## BUG-056 — the last sales of the list without a grade
- **Found:** 2026-12-26, in the check after the deploy of `3a5a012`: `/api/health?ready=1` showed 12 and 8 failed Devnet calls while
  Devnet itself was healthy. Older than that release: the code dates from the Integrity Passport.
- **Cause:** see the table. The exact text of the refusal was not seen in the logs; the count (55 against 50), the two sales at the
  end of the list and the test below agree with it.
- **Fix:** all sales with one call, mints and vaults of the listed sales with one, contributions with one per listed sale: 14 at
  most, however many sales there are. A read that fails is an error, not an empty vault. The unlock tracker read one sale per call
  (up to 50) and now reads 100 per call.
- **Tests:** `tests/unit/sales-list.test.ts` (5; three fail on the former code) refuses every call after the 50th. Real Devnet, local
  build: all nine sales graded, the seven that had a grade kept it.
- **Same limit, not yet measured:** portfolio risk (up to 12 tokens) and copy signals (up to 10 wallets) may need more than 50
  calls for one request on Mainnet. Both catch the failure and show less, without saying so.

## BUG-058 and BUG-059 — sending to a wrong address
- **Found:** 2026-12-26, walking through deposit and withdrawal on a phone screen. No case with a user is known; vaults are open on
  Devnet only. BUG-057 is described below.
- **BUG-058, cause:** only the form of the address was checked, in the browser and on the server. The program accepts any address.
- **Fix:** the server looks the recipient up and refuses programs, accounts of the two token programs and Squads multisig
  accounts (`badRecipient` in `src/lib/solana/squads.ts`); if the lookup fails, no transaction is built. The form refuses the
  vault itself, its multisig and the vault's tokens at once. One text in 7 languages.
- **Not covered:** an account of any other program is accepted, because program-owned wallets (other vaults) are valid
  recipients. A new, wrongly typed wallet address cannot be recognised.
- **BUG-059, fix:** one copy function that reports failure; the wallet menu shows the whole address, so it can be copied by hand.
- **Tests:** `tests/unit/vault-recipient.test.ts`, two in `tests/e2e/account-wallet.spec.ts`.

## BUG-057 and BUG-060 — tidy header, Persian and Arabic text

- **BUG-057, found** in pictures on 2026-12-26. Outside the screen: English 163 px at 768; Russian 316 px at 768 and 163 at 1280;
  Spanish 69 at 1280. With the install button also English 23 px at 1024 and French 6 at 1280.
- **Fix:** the links replace the menu button by the length of the language's words. A first form dropped X and Telegram from the
  bar between 1024 and 1279 px; Safari's engine showed it. Now they stay, and the community page's link comes in at 1280 px.
- **Test:** `redesign.spec.ts` measures nine widths in seven languages, with and without the install button, and asks for a way
  to X and Telegram at each. It fails on the former builds.
- **BUG-060, cause:** a "$" before Latin letters takes the direction of the text around it; some figures were not formatted for the
  language; on phones the bar was 95 % opaque.
- **Fix:** the ticker is isolated in the messages and in project cards, figures use the language's digits, the bar is solid.
- **Test:** `redesign.spec.ts` measures where the "$" is drawn on three pages, the digits of the market summary and the bar's colour.
