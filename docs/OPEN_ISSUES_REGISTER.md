# Issue register

As of 2026-12-25, 16:00 UTC. Live build: `9a9315537d56` (commit `9a93155`, since 15:54 UTC), deployed with the owner's approval. This register checks every earlier claim again; it replaces the status columns
of [BUG_TRACKER.md](BUG_TRACKER.md) and of `BUG_REGISTER.md` (branch `claude/stability-validation`), which keep the long history.

**Words used**

| Status | Meaning |
|---|---|
| OPEN | Exists today |
| FIXED, NOT DEPLOYED | Corrected and tested on the branch. **Visitors still have the problem** |
| DEPLOYED | The correction is in the live build and its test passes. How far it was seen working on the live site is in "Evidence" |
| LIMITED | Our part is done; the rest is a limit of a free service |
| OWNER | Needs a decision, an account or a device that only the owner has |

Severity: P0 site or data down, P1 a main function fails for real users, P2 a function fails at times, P3 annoying, P4 small.

## 1. Open, or live and still watched

| ID | Severity | Status | Evidence | Root cause | Recommended fix | Verification method |
|---|---|---|---|---|---|---|
| BUG-002 Cloudflare error 1102 | P1 | LIMITED | Last 24 h: 0 of 1,336 browser requests, 0 of 550 tool requests and 0 of 2,304 background jobs stopped (run 51673949589). CPU per browser request: half under 18 ms, 10 % above 262 ms | The Free plan allows 10 ms CPU per request; Cloudflare tolerates more only at low traffic. A cold start costs far more | The code part is done. Real public traffic needs the paid Workers plan (declined by the owner) or other hosting | Daily guard-rail check; a load test on a staging copy, never on production |
| BUG-036 several requests of one signed-in page answer 500 | P2 | **DEPLOYED** (`0c4dd2b`, 2026-12-25 00:29 UTC), first live sign good, **not yet proven** | Live logs, 24 h: `/api/me/summary` 2 of 10 and `/api/notifications` 1 of 36, once on the owner's iPhone. Local Worker before: 101 of 150 failed; after: 0 of 150, and 0 of 180 on fresh starts; 240 of 240 with 4 users at once, none got another user's data. Live, new release: 5 of 5 signed-in requests in one second answered 200 (2026-12-25 03:31 UTC) | Prisma joins equal reads of different requests in one queue; Workers forbids one request to wait for another's connection | None; watch | `tests/integration/request-loader.db.test.ts` (2 of its 4 tests fail on the old code); count the 500 answers of these routes in the live logs for the first days with signed-in visitors |
| BUG-039 Phantom sign-in stops when the site was opened from the iPhone's home screen | P2 | **CLOSED: live since 2026-12-25 08:22 UTC (`6e5b1c3`) and confirmed on a real iPhone** | Live logs 2026-12-25 03:31 UTC: opened at `/app`, connected in Phantom, came back, never asked for the text to sign. The owner confirmed (12-25): opened from the icon, no address bar, and Phantom returns to the site in Safari | iOS keeps the storage of a home-screen app apart from Safari; Phantom returns to Safari, where the one-time key does not exist. A web app has no address that Phantom could open, so iOS cannot send the user back by itself | At the owner's wish the sign-in now ends in the app: it finishes in Safari, which says so, and the app signs in by itself when it is opened again (`src/lib/server/app-link.ts`). Limits: one tap on the icon is needed; both halves must have the same network address within 5 minutes, so with iCloud Private Relay, or after a change of network, the app says that it did not work and offers OZRAN inside Phantom. Adding a second wallet from the app still needs the wallet's own browser | `app-link.db.test.ts` (6), `wallets.spec.ts` (4), also on the Cloudflare runtime. Firefox and WebKit: run 51747176010, none failed. HS-1 done by the owner on an iPhone on 12-25; the live log shows the whole way (08:24:12 to 08:24:55 UTC): connect, challenge, verify, collected by the app. Not checked: Private Relay (HS-1, step 6) |
| BUG-041 a page saved in the browser before a deploy opens without its files | P3 | **Cause corrected and LIVE since d277ac3 (2026-12-24, same cause as BUG-029)**; a second safeguard **LIVE since 2026-12-25 10:36 UTC (`43bb656`)** | Two cases in the live log: 12-24 10:10 UTC (Safari, 21 files) and 12-25 08:25 UTC (Phantom's browser, 10 files). In both the browser asked for old files while the server had just answered with the new page. Files of the second case are named in the deploy logs of `cfd40fb` and `f81eb8e`, the releases before the correction | Up to `f81eb8e` pages were sent with "may be shown for 30 days while a new one is fetched". Browsers that saved a page then can show it once more, until 2027-01-23 at the latest. Loading again cures it. The inline script first planned here would not help them (their saved page does not have it) and is not needed for new pages | `public/_headers`: browsers keep `/_next/static` files, whose names change with their content; `missingBuildFile()` in the Worker answers a missing one without running the app | `tests/unit/build-files.test.ts`; local Cloudflare runtime, second visit of `/fa/app`: 0 of 35 files over the network. **Live after the deploy: 0 of 35 (before: 35 of 35); a missing file answers 404 in 9 bytes, not kept by browsers** |
| S-6 token pictures come straight from addresses chosen by token creators | P3 | OPEN, needs a decision | Seen on 2026-12-25: a page with new tokens asked `ipfs.io`, `gateway.pinata.cloud` and private hosts for pictures. No page address is sent (`no-referrer`), but the host sees the visitor's IP address, and the picture can be anything | Market data carries the creator's picture address | Show only pictures from known picture hosts, else the letter icon (small change, some tokens lose their picture) | None yet |
| BUG-040 a news item reached nobody when an account was deleted at the same moment | P3 | **LIVE since 2026-12-25 08:22 UTC (`6e5b1c3`)** | Local run 2026-12-25: `Notification_userId_fkey` violated, 0 of all readers told; 6 of 6 parallel runs failed | The list of readers was read first and written after; one deleted account refused the whole insert | The list is read again, at most three times | `news-retry.test.ts` (failed before); 3 full parallel runs passed |
| BUG-037 a refused image download can lose the nightly backup | P2 | **LIVE** since 2026-12-25; the first scheduled backup with it passed at 08:59 UTC (run 51759232628: 68 tables, 795 rows, restored) | "Data limit exceeded" stopped browser tests on 2026-12-24 (last: run 51678486528). Not seen in a backup yet. New script: real run 51679947747, 68 tables, 778 rows, restore and decryption checked | Registries limit GitHub's shared machines; the backup asked one registry once | None for the backup; watch. The release run and the browser tests still ask one registry: on 2026-12-25 10:26 UTC a release stopped there, before any change to the site, and passed when started again | `tests/unit/workflow-guards.test.ts`; first scheduled backup, 2026-12-25 |
| BUG-038 pages wider than a 320 px phone | P3 | **DEPLOYED** (`0c4dd2b`, 2026-12-25 00:29 UTC) | 20 of 35 language/page pairs were 4 to 39 px too wide (home, OZRN, community); after: 0. Live after the deploy: 6 pages at 320 px, 0 too wide | Grid columns without a limit grow with their longest text | None | `tests/e2e/redesign.spec.ts` "public pages fit a 320 px phone" (fails on the old build) |
| BUG-019 market data refused by the provider | P2 | LIMITED | Last 24 h: 18 of 169 market requests answered 502 (10.7 %); browsers 15 of 162. Five came right after the deploy, during our own check | No `JUPITER_API_KEY` is set, so the site uses Jupiter's keyless service, which refuses short bursts; all visitors share the Worker's addresses | Owner: a Jupiter API key as the GitHub secret `JUPITER_API_KEY` (the code supports it). Its price and limits were **not checked**: the provider's pages cannot be opened from here | `production-analytics.yml` mode `market`, a week before and after |
| BUG-022 database allowance | P1 | OWNER | The outage of 12-22/23 is over; sleep mode and the 0.25 CU limit are active. Compute hours used are **not known** | Neon Free gives limited compute hours; the old project used them up | Owner reads Neon → `ozran-2` → Usage → Compute; decide before it reaches 80 % | The number on two days, then projected over a month |
| BUG-020 late checks | P3 | LIMITED | 3 to 4 uptime checks a day instead of 96; backups run hours late | GitHub delays and drops scheduled runs | An outside uptime service (free ones exist) as a second watcher | Count of checks per day |
| TEST-2 the Safari-engine tests end with dozens of failures at once | P4, tests only | CORRECTED on `claude/final-stabilization`; used from the next release on | Run 51770311153 (2026-12-25): 283 tests passed, then the temporary test server stopped and the other 88 found nothing to connect to. Visitors are not affected: the live site does not use that server | The development server of Next.js 16.5.0 aborts by itself ("transient_ref_count underflow"); its makers know the fault (vercel/next.js 101091) | `scripts/e2e-dev-server.mjs` starts it again and lets requests wait meanwhile | Server stopped on purpose in the middle of a local run of 24 tests: all passed, one of them at its second try; `tests/unit/workflow-guards.test.ts`; first use on GitHub: run 51773065071 passed (the server did not stop in it; one test that waits for the live Devnet chain needed its second try) |
| BUG-034 limits passed by a few | P4 | OPEN | 29 followed wallets instead of 25 with many requests in the same instant | The count and the write are two steps | A database lock per user; only when that code is changed for another reason | A test with 40 simultaneous requests |
| BUG-008 shared market requests | P2 | DEPLOYED, **cause not proven** | The failure was never reproduced, before or after | Assumed: one stopped request passed its error to others | None unless seen again | Live logs: groups of 500 on market routes |
| PH-1 Phantom: approving a **transaction** on a real iPhone | P1 until tested | OWNER | Sign-in worked once on the owner's iPhone (2026-12-24 05:52 UTC). Transactions: **not tested** on a real phone | - | Manual test on Devnet | [MANUAL_VERIFICATION.md](MANUAL_VERIFICATION.md), "Transactions" |
| PH-2 Android, hardware wallets | P2 until tested | OWNER | Simulated only | - | Manual test | Same page |
| SF-1 Solflare | P2 until tested | OWNER | Simulated wallet with Solflare's name: connect, sign in, reload, sign out pass on desktop and in an in-app browser; the app link is correct (3 tests, new). The real app: **not tested** | - | Manual test | Same page, "Solflare" |
| TG-1 the site's own Telegram alerts | P2 until tested | OWNER | The deploy of 17:32 UTC set both secrets. No message from the site itself has been seen | - | Owner: Admin → alerts → test | A message arrives |
| TG-2 a failed backup sends no Telegram message | P3 | OPEN | It opens a GitHub issue only (issue 1 is still open from 12-22/23) | Never built | Add the message to the backup workflow; needs the owner's yes, as it is new behaviour | A forced failure in a test run |
| GH-1 live branch not protected | P2 | OWNER | GitHub reports `protected: false`, no rule sets | Needs the owner's rights | Settings → Branches → rule for `claude/ozran-build`: no force push, no deletion | `gh api …/branches/claude/ozran-build` |
| GH-2 update alerts for dependencies off | P3 | OWNER | Dependabot updates disabled; the weekly scan covers it in part | Setting | Settings → Advanced Security → Dependabot alerts | Same page |
| M-5 page security header allows inline scripts | P3 | OPEN | Live header has `script-src 'unsafe-inline'` | Next.js start scripts in prerendered pages | Enforce Trusted Types after reading the reports ([CSP_PLAN.md](CSP_PLAN.md)) | Header check and e2e |
| M-6 no request limits at Cloudflare's edge | P2 | OWNER | Not configured; limits exist inside the app only | Dashboard setting | A rate rule for `/api/*` | A test on staging |
| UX-1 text typed into the token form in its first moment is lost | P4 | **Corrected on `claude/domain-ozran-ir`, goes live with the domain** | Live version: 2 of 2 visits lost the name when it was typed as soon as the field appeared. Corrected version: kept in 6 of 6, with delays of 0 to 3 s | The form filled itself with an empty state or the older draft when its code started, over what was already typed | The form takes over what is in the fields. The Safari-engine run 51836991852 then showed a second fault on the development server: the empty start form was saved over the draft before the draft was read. It is no longer saved | `weak-connection.spec.ts`, "UX-1" |
| TEST-3 a Safari-engine test needed a second try | P4 | **Corrected on `claude/domain-ozran-ir`** | `sale-room.spec.ts:13` failed once and then passed, in both runs of 2026-12-25. On a fresh development server here the first answer took 10.2 s, the next ones 0.01 s; the live site needs 0.5 s | The test server builds the route at the first request, inside the 15 s the page gets | The test asks for that answer first | Passes at the first try in the browser matrix |
| TEST-4 one Safari-engine test needed a second try | P4 | **Open, watched; cause not proven** | Run 51836991852, `app.spec.ts:29`: "socket hang up" on one request to the development server, passed at the second try | Not known. Seen once | None yet | Look at it again if it returns |
| S-5 5 moderate npm notices | P4 | OPEN | Scan 51673964971: 0 critical, 0 high, 5 moderate | `@solana/web3.js` 1.x → `jayson` → `stream-json`; that code is not called | Move to the new web3 library, after the release | Weekly scan |
| L-1 Rust notices | P4 | OPEN | 18 notices (12 unmaintained, 6 unsound) and 3 withdrawn versions; no known vulnerability outside the 13 reviewed ones | Solana and test tooling | Update with Anchor/Solana, before the external audit | Weekly scan |
| L-4 no own domain | P3 | OWNER | Bought on 2026-12-25, waiting for the registry; the release for it is prepared, not live | - | Steps in `DOMAIN.md` on the branch `claude/domain-ozran-ir` | The site opens there |
| CR-01 to 04, 16, 17, 19, 20, 24 taking payments | see there | OWNER, lawyer | [COMMERCIAL_READINESS_AUDIT.md](COMMERCIAL_READINESS_AUDIT.md), section 12: the corrections in the code are made (CR-05 to 15, 18, 21, 22, 23). These points are left | - | Section 11 there, steps 1, 2 and 4 | One real payment, approved separately |

## 2. Before Mainnet only

| ID | Severity | Status | Evidence | Root cause | Recommended fix | Verification method |
|---|---|---|---|---|---|---|
| H-4 no independent audit | Critical for Mainnet | OWNER | None exists. All reviews here are internal | - | Send [AUDIT_PACKAGE.md](AUDIT_PACKAGE.md) to an audit firm | The firm's report, all serious findings closed |
| H-3 one key can replace the programs | High | OWNER | Devnet authority is one key; the multisig was rehearsed with a throwaway program | - | Squads multisig | Authority read from the chain |
| H-2 administrator uses a phone or browser wallet | High | OWNER | Second factor is active since 2026-12-24 | - | Hardware wallet in `ADMIN_WALLETS` | Sign-in with it |
| LP-2 a curve's creator chooses the platform treasury | Medium | OPEN | Such curves are hidden from lists and carry a warning | Program design | Fix the address in the program version that goes to the audit | Program test |
| M-4 / LP-3 treasury empty on Mainnet | Medium | OWNER | 0 SOL | - | About 0.002 SOL, when Mainnet is approved | Balance |
| TOK-1 token allocations | - | OWNER | Not approved | - | Owner's decision | Written approval |

## 3. Fixed and live

Every row is in the live build. "Test" is the regression test; "live" is what was seen on the live site.

| ID | Severity | Root cause (short) | Evidence and verification |
|---|---|---|---|
| BUG-001 | P0 | A request option that Workers refuses | Tests `rpc-failover`, `workers-compat`; live: `/api/status` shows both Solana networks working |
| BUG-003, BUG-004 | P4 | Wrong tests | The tests themselves |
| BUG-005 | P2 | A token was recorded only while the page stayed open | Tests; live: checked on Devnet 2026-12-17 |
| BUG-006 | P4 | Evidence script used too little liquidity | Devnet run 50083086010; script only, no regression test |
| BUG-007 | P3 | Two texts missing, checker could not see it | Test; `i18n:check`: 4,957 texts, 0 problems |
| BUG-009 | P1 | Passphrase missing, then a wrong comparison | Scheduled backup 2026-12-24 08:50 UTC (51549284651) and manual 22:40 UTC (51679947747), both restored as a test |
| BUG-010, 011, 013 to 018, 021 | P3, P4 | See `BUG_REGISTER.md` | A named regression test each; not all can be seen from outside |
| BUG-023 | P1 | One late file replaced the site with an error page | e2e `weak-connection` |
| BUG-024 | P3 | The service worker kept an old language | e2e `pwa`; reproduced live before, gone after |
| BUG-025 | P1 | Phantom's own error -32603 | e2e `wallets`; live: one real sign-in on an iPhone |
| BUG-026 | P2 | "Try again" reused the failed files | e2e `weak-connection` |
| BUG-027 | P3 | Safari reported a header meant for Chromium | Unit `report-only-header`; live: a real iPhone sent 2 reports for the app page, 16 on the release before |
| BUG-028 | P2 | An alert was sent once, without a second try | Unit `uptime-check`; live: messages arrived |
| BUG-029 | P2 | An old page was kept across releases | Unit `page-cache` |
| BUG-030, 031, 032 | P2 | One failed request removed good data or stayed silent | e2e `failed-requests` |
| BUG-033 | P3 | Bad characters and equal first requests answered 500 | Integration and API tests |
| BUG-035 | P4 | Two English words in every language | Corrected texts are in the live build; `i18n:check` finds missing texts, **not** hard-coded ones, so there is no regression test |

BUG-012: the number appears in no commit, document or test of this repository. It was never used.

BUG-006 and BUG-035 have no regression test. The tests for 022, 023, 027 and 028 exist but do not name the bug; the tables link them.
Test-only faults corrected: the page-weight test looked too early (`6257d2e`), the trust-signal test failed when
the chain was unreachable (`c883fb7`), and the bell test did not expect news published by other tests in the same second
(`09e35e6`; the extra notification was found in the test database 0.8 s after the test's own).
