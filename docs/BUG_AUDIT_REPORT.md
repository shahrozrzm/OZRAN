# Bug audit report — 2026-12-12

Scope: the whole repository on branch `claude/ozran-build` (starting from `93fafd7`), as asked in the "Comprehensive Bug Fix, Security Audit & Quality Assurance" task. This is an internal review by the development assistant, **not an independent audit**.

## What was inspected

| Area | How |
|---|---|
| All 145 API routes | Read every route for auth, ownership, validation, CSRF wrapper and error mapping; ran an automated probe (1,214 unauthenticated or malformed requests against a local production build) |
| Client transaction flows | Every call of `waitForConfirmation` / `sendWithWallet` in `src/components` (Token Creator, Launchpad sale, curves, locks, vaults, copy and vault automation) |
| Project review workflow | Owner edit, submit, launch, admin approve/reject/suspend/feature routes |
| Admin roles | Role create/edit, user role/status changes |
| Programs | `cargo test --workspace` for `ozran-launchpad` and `ozran-trading-vault`; source review of fee, PDA and authority checks (no program change was needed) |
| UI | Full Playwright suite (desktop Chromium + mobile Pixel 7 smoke), all six locales in the i18n checker |
| Tooling | TypeScript, ESLint, production build, `npm audit`, secret scan |

## Bugs found and fixed

| # | Severity | Bug | Files | Root cause | Fix | Regression test | Commit |
|---|---|---|---|---|---|---|---|
| B-1 | **High** (financial display) | A transaction that was sent but **not confirmed within 90 s** was shown as done ("Bought", "Lock created", "Vote recorded", etc.). It may later expire, so the user could believe a purchase, lock or vault action happened when it did not | `trade-panel.tsx`, `curve-create.tsx`, `curve-detail.tsx`, `lock-manager.tsx` (×2), `vault-automation.tsx`, `copy-automation.tsx`, `vault-detail.tsx` (×2), `send-tx.ts` | `waitForConfirmation` returns `false` on timeout; these callers awaited it but ignored the result and continued to the success path | New `confirmOrThrow` throws `TX_UNCONFIRMED`; all ten call sites use it. A new message in all 6 locales says "Sent, but not confirmed yet … check the explorer before trying again" | `tests/unit/send-tx-errors.test.ts` (7 tests, incl. a source guard that fails if any component awaits `waitForConfirmation` without using the result, except three flows whose server route verifies the transaction on chain). Verified the guard fails on the old `trade-panel.tsx` | `6732765` |
| B-2 | Medium | Project status changes were **not atomic**: two reviewers approving at once both succeeded and wrote two history rows; an owner editing an approved project put it back in review **without a history row**; a listed project could be "rejected" and a suspended one "suspended" again | `src/lib/server/projects.ts`, `api/projects/[id]/route.ts`, `…/submit`, `…/launch`, `api/admin/projects/[id]/review/route.ts` | Read-then-write without a status condition; history written separately | `transitionProject()` updates only `WHERE id AND status = from` inside a DB transaction and writes the history row in the same transaction; a lost race returns 409. Reject only from `PENDING_REVIEW`; re-suspend refused | `tests/integration/project-review.db.test.ts` (3 new tests, failed on old code — checked with `git stash`) | `43aa965` |
| B-3 | Low | Curve sync/migrate (and other routes taking a signature) answered **502 `RPC_ERROR WrongSize`** for a well-formed base58 string that is not 64 bytes | `src/lib/server/validators.ts` | The check was a regex only; the RPC rejected the value | `isSignature` also decodes and requires exactly 64 bytes; shared `zSignature` | `tests/unit/validators-signature.test.ts` (3 tests) | `4097674` |
| B-4 | Low (test) | After B-3, `trade-record-pool.db.test.ts` used fake 2×32-byte strings as signatures and failed; this also **blocked the Cloudflare deploy of `d13c370`** (the CI gate worked as intended) | `tests/integration/trade-record-pool.db.test.ts` | Unrealistic fixture | Fixture now uses real 64-byte values; no assertion changed | the test itself (8/8) | `ee60f1f` |
| B-5 | Low (reliability) | 429 responses had no standard `Retry-After` header; a full e2e run from one IP could hit the wallet-challenge limit (20/min) and fail one sign-in | `src/lib/server/api.ts`, `tests/e2e/helpers.ts` | Header missing; helper did not wait | 429 sends `Retry-After`; the e2e helper waits as told (max 3 tries). **The limit itself is unchanged** | `tests/unit/api-retry-after.test.ts` (2 tests) | `ee60f1f` |
| B-6 | Low (lint) | Unused expression in `admin/ops.tsx`, unused constant in a test, anonymous default export in `worker.ts` | 3 files | — | Rewritten; ESLint now 0 errors, 0 warnings | ESLint | `6732765`, `ee60f1f` |

| B-7 | Low (wrong status shown) | When the public Devnet RPC failed or rate-limited, the create-curve page and the project sale card said **"the launchpad program is not deployed"** and hid the form; the curve cron logged "program not deployed". Found as a CI flake (Firefox, `curves.spec.ts`, run 49023899559) | `src/lib/server/launchpad-sale.ts`, `api/launchpad/curve-config`, `api/projects/[id]/sale`, `api/cron/curves`, `curve-create.tsx`, `onchain-sale.tsx` | `programDeployed(...).catch(() => false)` turned an RPC error into "not deployed" | `programDeployedOrUnknown` returns true/false from the chain, the last known value on error, or `null`; the UI shows "Network status unknown" (6 locales) instead of a false claim; the cron reports "status unknown" | `tests/unit/program-deployed.test.ts` (4; the route test fails on the old code) | (commit after `c91f755`) |

The Super Admin escalation fix (`d13c370`) is a security finding; see `SECURITY_AUDIT_REPORT.md` (S-1).

## Reported but not a code bug

| Observation | Finding |
|---|---|
| First full e2e run: 11 failures ("Something went wrong" on the project page, curves, trade, trust UI) | **Test-environment artifact.** The `next-server` process from the previous build was still running and served a mix of old and new build files (`pkill -f "next start"` does not match the `next-server` process name). After restarting it cleanly, the same 31 tests passed (31/31), and the full suite passed except B-5 |
| Proxy errors for `ipfs.io`, `coingecko` images, `static.datapi.jup.ag` during e2e | This sandbox's network allowlist, not the app; the pages handle the failed images |

## Not fixed (documented)

| # | Severity | Item | Why not fixed |
|---|---|---|---|
| U-1 | Low (UX) | Curve buy panel checks `cost > SOL balance` but not the network fee and the token-account rent (~0.002 SOL) for a first buy | The transaction is simulated before the wallet is asked to sign, so the user sees a clear failure and no funds move. Kept as a UX improvement in `REMAINING_ISSUES.md` |

## Evidence

- Commits: `6732765`, `43aa965`, `4097674`, `d13c370`, `ee60f1f` on `claude/ozran-build`.
- Test runs and counts: `docs/TEST_RESULTS.md`.
