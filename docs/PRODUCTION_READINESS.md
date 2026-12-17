# Production readiness — engineering audit (2026-12-17)

## Classification: **INTERNAL TESTING ONLY**

The platform is not declared bug-free. This classification is for the live site as it is now (build `8942f77f8100`,
Solana Devnet only, Mainnet disabled). It is not for the branch fixes, which are not deployed.

### Why not higher

| Blocker | Severity | Who can clear it |
|---|---|---|
| No database backup has ever completed (BUG-009) | P1 | Owner: set `BACKUP_PASSPHRASE`, run the workflow once |
| Error 1102 bursts under sustained load on the Workers Free plan (BUG-002) | P1 | Owner decision (paid plan) or more CPU work verified with a 50/50 deployment |
| Paid token creation can go unrecorded if the tab closes (BUG-005) | P2 | Fixed on the branch (c9292b3); needs deployment and a real Devnet check |
| Eleven fixes from this audit (BUG-005, 007, 008, 010, 011, 013, 014, 015, 016, 017, 018) are on `claude/live-qa` only | — | Owner approval to deploy, then production verification |

### Why not lower

- No P0 defect found.
- Core workflows pass automated tests: unit, integration, e2e and Rust.
- The core workflows passed live checks today: sign-in, signed-in routes, CSRF, health, database routes.
- Financial records are verified on chain and written idempotently.
- Mainnet is off in code.

### Path to DEVNET BETA CANDIDATE

1. BUG-009: backup secret set, one successful run, artifact downloaded and its restore checked.
2. Deploy the audit fixes (owner approval), then run the production protocol from BUG_TRACKER: `/api/me` ×60, routes, sign-in, tail.
3. BUG-005 (+ BUG-015, BUG-017) fix deployed, then one Devnet creation with the page closed right after signing,
   recorded by the monitor job within about 10 minutes (fix and tests done on the branch).
4. BUG-002: either the paid plan, or an accepted, documented error rate for a small invited group, with the retry behaviour checked.

### Path beyond that (PUBLIC BETA / PRODUCTION) — not assessed as reachable now

Needs, at least:
- error 1102 resolved;
- an external review of the Anchor programs;
- the Squads multisig authority procedure executed for real;
- a Mainnet gate decision by the owner;
- monitoring that alerts on failed scheduled workflows.

None of these are in scope here, and Mainnet stays disabled.

## Production operations check (Phase 14)

| Item | State | Evidence |
|---|---|---|
| Backups | **Not working**: 5 of 5 scheduled runs failed, secret missing | BUG-009 |
| Backup script | Works: local drill dump → restore → identical tables/rows/migration → encrypt → decrypt | REGRESSION_TEST_REPORT |
| Restore drill on production data | Not done (not allowed without approval, and no backup exists) | — |
| Rollback | **Exercised today**: 80c24d5 → 8942f77 with owner approval; pushed 09:44:51, live 09:50:40 (~6 min), startup back to 24 ms | BUG_TRACKER |
| Deploy pipeline | Push to `claude/ozran-build` → Cloudflare deploy + Firefox/WebKit matrix; last 4 deploys succeeded | `gh run list` |
| Diagnostics | `production-diagnostics.yml`: deployments list + tail summary per version | 7a14d99 |
| Uptime monitor | Running (last run success 08:39) | `gh run list` |
| Alerting on failed workflows | **Missing**: backup failures went unnoticed for 5 days | BUG-009 root cause |
| Emergency switches | Present (admin), audit-logged; alert failure now logged (BUG-016) | code |
| Mainnet | Disabled (`mainnetEnabled: false`), automation refuses Mainnet in code | code, `/api/health` |

## Owner decisions needed

1. Set `BACKUP_PASSPHRASE` (GitHub → Settings → Secrets and variables → Actions), then run "Database backup" once.
2. ~~Approve the BUG-005 + BUG-015 fix~~ — approved and done on the branch (c9292b3, 6b053a3; BUG-017 and BUG-018
   found and fixed with it).
3. Approve deploying the audit fixes on `claude/live-qa` to production (with the usual verification and rollback).
4. BUG-002: paid plan, or a 50/50 gradual-deployment test of steps 3+4, or accept the current rate for internal testing.
