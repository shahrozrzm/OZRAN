# Production readiness — engineering audit (2026-12-17)

## Classification: **INTERNAL TESTING ONLY**

The platform is not declared bug-free. This classification is for the live site as it is now (build `ba7b6e94f85c`: the audit fixes deployed 2026-12-17 12:50 UTC
in d95e9cb, the stability fixes deployed 15:53 UTC and the 429 retry deployed 16:33 UTC; Solana Devnet only, Mainnet disabled). Deployment evidence:
[BUG_REGISTER.md](BUG_REGISTER.md#production-deployment-2026-12-17).

### Why not higher

| Blocker | Severity | Who can clear it |
|---|---|---|
| Daily database backup not yet working from the default branch (BUG-009). A first backup and restore drill passed on 2026-12-17 from the fix branch | P1 | Owner: approve deploying 27d920d (backup script only) |
| Error 1102 bursts under sustained load on the Workers Free plan (BUG-002) | P1 | Owner decision (paid plan) or more CPU work verified with a 50/50 deployment |
| Paid token creation can go unrecorded if the tab closes (BUG-005) | P2 | Fix deployed (d95e9cb); needs one real Devnet creation with the page closed (owner) |
| BUG-008 fix deployed but not verified in production (no killed market request seen since) | P2 | Production evidence over time |

### Why not lower

- No P0 defect found.
- Core workflows pass automated tests: unit, integration, e2e and Rust.
- The core workflows passed live checks today: sign-in, signed-in routes, CSRF, health, database routes.
- Financial records are verified on chain and written idempotently.
- Mainnet is off in code.

### Path to DEVNET BETA CANDIDATE

1. BUG-009: ~~backup secret set, one successful run, artifact downloaded and its restore checked~~. Done 2026-12-17. Left: deploy 27d920d so the scheduled run uses the fixed script.
2. ~~Deploy the audit fixes~~ — done 2026-12-17 (d95e9cb); production protocol run twice, two tail runs, no error logs.
3. BUG-005: one Devnet creation with the page closed right after signing, recorded by the monitor job within about
   10 minutes (fix deployed; this check needs a real wallet, so the owner runs it).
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
| Backups | **One backup, by hand:** run 50170182813 on 2026-12-17 (64 tables, 711 rows, encrypted). The scheduled run still has the old script | BUG-009 |
| Backup script | Works: local drill dump → restore → identical tables/rows/migration → encrypt → decrypt | REGRESSION_TEST_REPORT |
| Restore drill on production data | **Passed:** run 50170345638, the backup decrypted and restored in a scratch database without contacting production. A wrong passphrase was refused | BUG-009 |
| Rollback | **Exercised today**: 80c24d5 → 8942f77 with owner approval; pushed 09:44:51, live 09:50:40 (~6 min), startup back to 24 ms | BUG_TRACKER |
| Deploy pipeline | Push to `claude/ozran-build` → Cloudflare deploy + Firefox/WebKit matrix; last 4 deploys succeeded | `gh run list` |
| Diagnostics | `production-diagnostics.yml`: deployments list + tail summary per version | 7a14d99 |
| Uptime monitor | Running (last run success 08:39) | `gh run list` |
| Alerting on failed workflows | **Missing in production**: backup failures went unnoticed for 5 days. A failed scheduled backup now opens a GitHub issue (dc9e5d4), deployed to the default branch 2026-12-17 15:44 (660074f); not yet triggered | BUG-009 root cause |
| Emergency switches | Present (admin), audit-logged; alert failure now logged (BUG-016) | code |
| Mainnet | Disabled (`mainnetEnabled: false`), automation refuses Mainnet in code | code, `/api/health` |

## Owner decisions needed

1. ~~Set `BACKUP_PASSPHRASE`~~. Done 2026-12-17; the first backup and the restore drill passed. Next: approve deploying 27d920d (the backup script fix) to the default branch.
2. ~~Approve the BUG-005 + BUG-015 fix~~ — approved and done on the branch (c9292b3, 6b053a3; BUG-017 and BUG-018
   found and fixed with it).
3. Approve deploying the audit fixes on `claude/live-qa` to production (with the usual verification and rollback).
4. BUG-002: paid plan, or a 50/50 gradual-deployment test of steps 3+4, or accept the current rate for internal testing.
