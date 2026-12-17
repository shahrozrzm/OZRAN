# OZRAN — comprehensive engineering audit (2026-12-17)

- **Repository:** `shahrozrzm/OZRAN`.
- **Work branch:** `claude/live-qa`, baseline commit 46468fb.
- **Production at audit time:** build `8942f77f8100` (Cloudflare `ce9a5220`), Solana Devnet only, Mainnet disabled.
- **Constraints kept:**
  - no new features;
  - no deploy;
  - no Mainnet, no token mint, no pool, no transfer, no authority change;
  - no secret read;
  - every fix small, isolated and covered by a regression test that fails without it.

## Companion documents

| Document | Content |
|---|---|
| [BUG_REGISTER.md](BUG_REGISTER.md) | Prioritized defect register (P0–P4), each with cause, files, reproduction, impact, fix, test, evidence, status |
| [ROOT_CAUSE_ANALYSIS.md](ROOT_CAUSE_ANALYSIS.md) | Why each defect happened; common patterns |
| [SECURITY_FINDINGS.md](SECURITY_FINDINGS.md) | Security findings, areas checked, dependencies, limits |
| [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md) | Production CPU by route and version, error rates, build/test timings |
| [REGRESSION_TEST_REPORT.md](REGRESSION_TEST_REPORT.md) | Fix → test → proof, full validation results, locale crawl |
| [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) | Classification, blockers, operations check, owner decisions |
| [BUG_TRACKER.md](BUG_TRACKER.md) | Running history of BUG-001…, including the BUG-002 production experiments |

## Phase 0 — discovery and baseline

**Stack**
- Next.js 16.5 (App Router), React 19.3, next-intl with 6 locales (en, zh, es, ar, fa, ru).
- Prisma 7 (query-compiler WASM + `@prisma/adapter-pg`) on Neon Postgres via Hyperdrive.
- OpenNext Cloudflare 1.20 with a custom `worker.ts`.
- `@solana/web3.js` 1.99.
- Anchor 0.32.1: programs `ozran-launchpad` and `ozran-trading-vault` (Devnet only).

**Size**
- 680 TS files: `src/app` 6.5k lines, components 17.6k, lib 11.7k, messages 32.9k (generated Prisma code excluded).
- 164 API routes (81 with mutations), 62 pages.
- 6.6k lines of Rust.
- 27 migrations.
- Tests: 73 unit + 44 integration test files, 29 e2e specs.

**Baseline results (before any change)**

| Check | Result |
|---|---|
| tsc | pass |
| eslint | pass |
| i18n check | 4 320 keys, 0 problems |
| vitest | 117 files, 643 passed, 1 skipped |
| cargo test | 92 passed |
| npm audit (prod) | 7 moderate, 0 high, 0 critical |

## Phases 1–13 — what was inspected

| Phase | Covered | Result |
|---|---|---|
| 1 Source | Route sweep of all 164 API routes (methods, `route()` wrapper, auth helper, zod, rate limit, DB use); server libs for auth, sessions, projects, token creation, trades, fees, webhooks, push, cache, RPC | Findings below |
| 2 Backend / API | `/api/me`, health, token creation (prepare/submit/finalize), trade record, launchpad projects/sale/launch/curves, wallet auth, Google OAuth, profiles, wallets, sessions, admin users/roles/alerts/errors/reconcile/emergency, governance, uploads, RPC proxy, webhooks, cron, copy-trade hook | BUG-010, 011, 014, 016; rest sound |
| 3 Cloudflare / OpenNext | 1102 history; "is not a function" (fixed by warm-up, rolled back); BUG-002 and BUG-008; the 10 warm-up/initialization points (done during today's steps 3+4 deployment) | BUG-002 open, BUG-008 fixed on branch |
| 4 Database / Prisma | Unique constraints on financial tables, atomic claims, transactions, request-scoped adapter, migrations | Sound; `TokenCreation.signature` not unique (BUG-015) |
| 5 Solana / Anchor | `cargo test` (92 pass); on-chain verification of token creation, trades and fees; BUG-005 recovery design | BUG-005, BUG-015 open |
| 6 Auth / session | SIWS nonce/expiry/purpose, OAuth state + PKCE, cookie flags, suspension, RESTRICTED handling | BUG-010 |
| 7 Frontend | Token-creation flow (BUG-005); e2e 226 tests; crawl (Phase 8) | BUG-005 |
| 8 i18n | Usage scan of all `t()` calls (3 250 literal, 235 template); 6-locale crawl with RTL/`lang` check | BUG-007 |
| 9 Security (OWASP) | See SECURITY_FINDINGS | No P0/P1 security defect found |
| 10 Performance | Production CPU per route and version (today), build/test timings | PERFORMANCE_BASELINE |
| 11 Testing / failure injection | RPC failure (reconcile), DB failure during review move, killed request (cache), failed key import, failing cron sync | Each became a regression test |
| 12 Known bugs | BUG-002, 005, 007, 008, `/api/me` init errors | 007 and 008 fixed on branch; 002 and 005 open; `/api/me` init: no "is not a function" on live code in today's checks (60/60) |
| 13 Code quality | Silent `.catch(() => …)` sweep (48 sites reviewed) | BUG-011, 014, 016; the rest are read paths with a sensible fallback |
| 14 Operations | Backups, restore, rollback, alerting | BUG-009; rollback exercised today |

## Defect summary

| ID | Severity | Status |
|---|---|---|
| BUG-002 Error 1102 under load | P1 | OPEN |
| BUG-009 No backup has ever run | P1 | OPEN (owner) |
| BUG-005 Token unrecorded after tab close | P2 | OPEN (approval) |
| BUG-008 Shared in-flight promise | P2 | FIXED on branch |
| BUG-010 RESTRICTED bypass on projects | P3 | FIXED on branch |
| BUG-011 Reconcile: RPC error = "missing" | P3 | FIXED on branch |
| BUG-014 Unreviewed launch parameters | P3 | FIXED on branch |
| BUG-007 Missing translation keys | P3 | FIXED on branch |
| BUG-013 Failed push key cached | P4 | FIXED on branch |
| BUG-015 One fee for two creations | P4 | OPEN (approval) |
| BUG-016 Silent failures | P4 | FIXED on branch |
| BUG-006 Evidence script liquidity | P4 | OPEN (test script) |

## Changes made (all on `claude/live-qa`, none deployed)

| Commit | Change |
|---|---|
| 1f3646c | BUG-007: 2 keys × 6 locales + code-usage test |
| 7a6bc01 | BUG-010: `loadProject` refuses RESTRICTED for edits (delete still allowed) + DB test |
| 6e23180 | BUG-011: `unverified` status, `discrepancy` flag + unit and route tests |
| 71efe46 | BUG-014: move to review first, no swallowed error + DB test |
| 89b9490 | BUG-008: per-request in-flight map on Workers + 4 tests |
| 730b466 | BUG-013: drop failed key import + test |
| 2133b11 | BUG-016: log/report 4 silent failures + test |
| (docs) | This report and the six companion documents; BUG_TRACKER rows updated |

No database migration, no change to Anchor programs, no dependency change, no configuration or secret change.

## Limitations and unverified assumptions

- **No production verification of any fix:** nothing was deployed.
- **BUG-002:** the cause of the 1102 bursts is a hypothesis (allowance-based enforcement) supported by today's data, not a proven mechanism.
- **Not re-run in this audit:**
  - line-by-line review of the Rust programs (tests only);
  - review of the client-side transaction inspection;
  - Firefox/WebKit e2e (CI runs them on deploy);
  - real-wallet browser signing;
  - browser performance metrics (LCP/CLS/INP).
- **Not checked:** Neon's own restore window on the current plan.
- **Webhook SSRF via DNS** names resolving to private addresses: not tested.
- **Admin role design** (moderators resolving alerts) is reported, not changed.
- The platform is **not** declared bug-free.
