# Production readiness — engineering audit (2026-12-17)

## Classification: **INTERNAL TESTING ONLY**

The plan to finish (open items, blockers, acceptance and finish criteria): [FINAL_COMPLETION_PLAN.md](FINAL_COMPLETION_PLAN.md).

The platform is not declared bug-free. This classification is for the live site as it is now (build `d91f9f3bf86d`: the audit fixes deployed 2026-12-17 12:50 UTC
in d95e9cb, the stability fixes deployed 15:53 UTC, the 429 retry 16:33 UTC, the backup script fix 22:24 UTC, BUG-002 options 2 and 7 on 2026-12-18 04:23 UTC, the cron split switched on 05:02 UTC, and the site texts updated 06:12 UTC; Solana Devnet only, Mainnet disabled). Deployment evidence:
[BUG_REGISTER.md](BUG_REGISTER.md#production-deployment-2026-12-17) and the sections after it, up to "Production deployment 7".

### Why not higher

| Blocker | Severity | Who can clear it |
|---|---|---|
| Production database down since 2026-12-22 (BUG-022) | **P0** | Owner: recovery option, then approval to deploy the fix |
| Error 1102 under sustained load on the Workers Free plan (BUG-002; root cause confirmed, external limitation documented 2026-12-18: 0 user-request kills in 32 h, 0 cron kills since the split) | P1 | Owner decided 2026-12-18: Free plan with guard rails and a daily check for the small Devnet group. Still open: accept BUG-002 as a Free-plan limitation, or Paid ($5/month). Public beta and Mainnet need Paid. See [BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md) §6 and §8 |
| BUG-008 fix deployed but not verified in production (no killed market request seen since) | P2 | Production evidence over time |

### Why not lower

- No P0 defect found in the audit of 12-17. BUG-022 (P0) appeared on 12-22.
- Core workflows pass automated tests: unit, integration, e2e and Rust.
- The core workflows passed live checks today: sign-in, signed-in routes, CSRF, health, database routes.
- Financial records are verified on chain and written idempotently.
- Mainnet is off in code.

### Path to DEVNET BETA CANDIDATE

1. BUG-009: ~~backup secret set, one successful run, artifact downloaded and its restore checked~~. Done 2026-12-17, and the script fix 27d920d is deployed. ~~Left: see the first scheduled run succeed~~: done, scheduled run 50254711856 passed on 2026-12-18 (started 08:12 UTC for a 02:17 schedule, BUG-020).
2. ~~Deploy the audit fixes~~ — done 2026-12-17 (d95e9cb); production protocol run twice, two tail runs, no error logs.
3. ~~BUG-005: one Devnet creation with the page closed right after signing, recorded by the monitor job~~. Done 2026-12-17 on the live site with the QA wallet: recorded about 7 minutes after sending, exactly once. Optional: one more with a real Phantom extension (owner).
4. ~~BUG-002: either the paid plan, or the Free plan with the guard rails and switch threshold~~. Decided 2026-12-18: Free plan with guard rails ([BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md) §6). Left: follow the daily check.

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
| Backups | **Working:** runs 50170182813 and 50171109335 on 2026-12-17 (64 tables, 711 rows, encrypted). The first **scheduled** run passed on 2026-12-18: run 50254711856, 64 tables, 721 rows, restore test and decrypt check OK. Scheduled runs start hours late (BUG-020) | BUG-009 |
| Backup script | Works: local drill dump → restore → identical tables/rows/migration → encrypt → decrypt | REGRESSION_TEST_REPORT |
| Restore drill on production data | **Passed:** run 50170345638, the backup decrypted and restored in a scratch database without contacting production. A wrong passphrase was refused | BUG-009 |
| Rollback | **Exercised today**: 80c24d5 → 8942f77 with owner approval; pushed 09:44:51, live 09:50:40 (~6 min), startup back to 24 ms | BUG_TRACKER |
| Deploy pipeline | Push to `claude/ozran-build` → Cloudflare deploy + Firefox/WebKit matrix; last 4 deploys succeeded | `gh run list` |
| Diagnostics | `production-diagnostics.yml`: deployments list + tail summary per version | 7a14d99 |
| Uptime monitor | Running (last run success 08:39) | `gh run list` |
| Scheduled workflows (uptime monitor, backup) | **Unreliable timing:** GitHub ran the 15-minute uptime monitor 5 times in 24 h and starts the nightly backup 6–19 h late | BUG-020 |
| Alerting on failed workflows | **Missing in production**: backup failures went unnoticed for 5 days. A failed scheduled backup now opens a GitHub issue (dc9e5d4), deployed to the default branch 2026-12-17 15:44 (660074f); not yet triggered | BUG-009 root cause |
| Emergency switches | Present (admin), audit-logged; alert failure now logged (BUG-016) | code |
| Mainnet | Disabled (`mainnetEnabled: false`), automation refuses Mainnet in code | code, `/api/health` |

## Owner decisions needed

1. ~~Set `BACKUP_PASSPHRASE`~~. Done 2026-12-17; the first backup and the restore drill passed. The script fix 27d920d was approved and deployed.
2. ~~Approve the BUG-005 + BUG-015 fix~~ — approved and done on the branch (c9292b3, 6b053a3; BUG-017 and BUG-018
   found and fixed with it).
3. ~~Approve deploying the audit fixes on `claude/live-qa` to production~~ — approved and deployed 2026-12-17 (d95e9cb).
4. ~~BUG-002: paid plan, or the Free plan with guard rails~~. Decided 2026-12-18: Free plan with guard rails (§6 of [BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md)). Code options 2 and 7 were approved and deployed on 2026-12-18 (§7); the other code options in §3 still need approval.
