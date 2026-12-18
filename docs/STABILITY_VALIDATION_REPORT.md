# Stability validation — BUG-009, BUG-005, BUG-008, BUG-002 (2026-12-17)

Branch `claude/stability-validation` (from `claude/live-qa`). Production at the time: build `d95e9cb7023d`, Cloudflare
version `6d2673ae`, Solana Devnet only, Mainnet disabled.

**Not changed in this phase:**
- no deployment;
- no write to the production database;
- no key, secret, fee or other setting;
- no Mainnet transaction;
- no purchase.

Launchpad, Trading Vault and the other financial features were not touched.

The platform is not declared bug-free. A passing CI run was not counted as verification of anything below.

## Summary

| Item | What was tested | Result | Status |
|---|---|---|---|
| BUG-009 backup | Daily backup runs; access to set the secret | The backup failed every day because `BACKUP_PASSPHRASE` was not set. The owner set it later the same day. The first run then exposed a second bug (a comparison-order error), which was fixed. The first backup and the restore drill passed (runs 50170182813 and 50170345638). | **Fixed:** 27d920d deployed, and a backup from the default branch passed. **First scheduled run observed 2026-12-18** (run 50254711856, 64 tables, 721 rows) |
| BUG-005 tab closed after signing | 3 real Devnet creations through the real wizard, on the production build (local server, local database) | All 3 scenarios behaved correctly | **VERIFIED** (owner accepted 2026-12-17). Verified on Devnet: locally (3 scenarios), then on the production Worker (2026-12-17 22:34–22:46, scenario A2, owner-approved). See BUG_REGISTER. Real Phantom not tested. |
| BUG-008 shared in-flight promise | Controlled local test, old vs new production code; 24 production trials with Workers Logs | Old code shares one in-flight load across requests and the new code does not. The failure itself was **not reproduced** in either environment. | **Not verified** |
| BUG-002 error 1102 | 7 days of Cloudflare Workers Logs (55,189 invocations), 15 days of GraphQL analytics, the official limits | Cause identified with data (below); final report [BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md) | **OPEN, reduced**: every-minute job 0 kills since 8e0ca93; owner decision (Free with guard rails, or Paid) |
| BUG-019 (new, P4) | Found during the BUG-008 production trials; fix checked in local workerd (§5) | Two near-identical search requests each call Jupiter; the second is often rate-limited (502). Fixed on the branch: the pair now makes one load | **FIXED, not deployed** |
| BUG-006 (P4, test script) | Devnet executor evidence run (§5) | All checks pass; 12 transactions finalized | **FIXED, verified on Devnet** |

---

## 1. BUG-009 — database backup

- **Evidence:**
  - the last 5 scheduled runs of "Database backup (daily, encrypted)" failed: 49130962823, 49347244789, 49654048116, 49807713966, 50009961487 (12-13 to 12-17);
  - they stop at "Check settings" because `BACKUP_PASSPHRASE` is missing.
- **Why this session did not set it:** the GitHub Actions secrets API is refused by this session's network proxy ("Access to this GitHub Actions path is not permitted through this proxy", HTTP 403). That is also the safer outcome: the passphrase is the only protection of the backup artifacts, which signed-in GitHub users can download because the repository is public. It should exist only with the owner, for example in a password manager.
- **Owner steps:**
  1. Create a random passphrase of at least 24 characters in a password manager and keep it there.
  2. GitHub → repository Settings → Secrets and variables → Actions → New repository secret. Name `BACKUP_PASSPHRASE`, value = the passphrase.
  3. Actions → "Database backup (daily, encrypted)" → Run workflow. The run must end green.
  4. Actions → "Database restore drill (no production access)" → Run workflow on branch `claude/stability-validation`. Leave the run id empty to use the latest successful backup.
- **What the restore drill does** (`.github/workflows/db-restore-drill.yml`, added in this phase):
  1. downloads the encrypted artifact and checks its SHA-256;
  2. checks that a wrong passphrase is refused;
  3. decrypts the dump and restores it into a scratch Postgres 18 on the runner;
  4. prints table and row totals, the latest migration and the newest `User` row time.

  It never connects to production. The decrypted file is deleted at the end. Logs show totals only.
- The backup workflow itself also restores the fresh dump into a scratch database before it encrypts it (`scripts/db-backup.sh`). The drill adds the check that matters for a real recovery: that the *stored* artifact can be opened with the passphrase and restored.
- **Status:** OPEN until one backup run and one drill run have succeeded. Nothing about the backup is verified yet.

## 2. BUG-005 — token created on chain, page closed after signing

**Setup:**
- the production code `d95e9cb`, built locally (`next build`, Mainnet off);
- the local database (not production), the real Solana Devnet, and the real create wizard driven by Playwright;
- a QA wallet that signs with a Devnet test keypair. It is a stand-in for Phantom; no browser extension was used.
- A local fee row (0.01 SOL to a QA treasury address) so the fee path is exercised.
- The 5-minute Cloudflare schedule was simulated by calling `/api/cron/monitor` with the derived cron key, as `worker.ts` does.

| Scenario | What happened | Result |
|---|---|---|
| **A1** Page closed after the wallet signed, **before** broadcast | Transaction never sent. The monitor run at +2 min 10 s checked it and claimed nothing; a later run did the same. | Nothing recorded, wallet not charged (balance unchanged), creation stays PREPARED. Correct. |
| **A2** Page closed right **after** broadcast, before the page saw the signature | Devnet tx `5aimDTpThnzyho8w5mGpqzXKW4S2Nq4Ss6oKdM8XLdCtUkECNaa1wXcqTSjMfPihoH4arEtLYJiyJAGsNrKbC34w` finalized. Monitor before the 2-minute minimum age: checked 0. At +2 min 36 s: checked 2, claimed 1, confirmed 1. | CONFIRMED. 1 fee receipt (10,000,000 lamports to the treasury), 1 transaction record, token row. My Tokens API and page list `QA5A` (mint `75L1DpLtaXwsBGeEmwAc5ynH4FtiMspwa6JhqAjcExrR`). |
| **B** Page closed after the pending entry was stored, before submit; user returns 3.5 s later | Devnet tx `2LkZgf7HBBPj3PaWgBhrXrv1rMxTRfsnKK7UZ2p8Uz5son7TcG4xm9UFsXtsim7DNe7DawVuAfXXUUVxTB7gQUNz`. On return, the page re-sent submit itself (HTTP 200) and showed "QA5B is live". | CONFIRMED. Pending entry removed, 1 fee receipt, 1 transaction record. My Tokens lists `QA5B` (mint `3ciyUsKWcu9vGMJX36tyrCVD2m5u2MPiB8aFJQ8bZETm`). |

**Cross-checks:**
- The treasury went from 0 to 20,000,000 lamports, which is 2 fees and matches the 2 receipts.
- Each mint has supply 1,000,000 and exactly one on-chain signature.
- A second monitor run claimed nothing (no double processing).

**Not verified:**
- the same flow on the production Worker: Cloudflare's cron, Neon through Hyperdrive, and the Workers CPU limit. The monitor job is killed by error 1102 in 1.5 % of its runs (section 4). A killed run is retried 5 minutes later, so recovery can be delayed.
- A real Phantom extension.

**Later on 2026-12-17 (owner-approved):** scenario A2 was run on the production Worker, with the production database and the real cron. The creation was recovered by the 22:40 cron run and recorded exactly once, with 1 fee receipt and 1 transaction record. It was unchanged after the next run. Details: [BUG_REGISTER.md](BUG_REGISTER.md#bug-005--token-not-recorded-when-the-tab-closes-after-signing-p2).

## 3. BUG-008 — in-flight promise shared across requests

### Controlled local test (old vs new production code)

**Setup:**
- OpenNext builds of the old production code `8942f77` (before the fix) and the current `d95e9cb`;
- each run in local workerd with `wrangler dev`;
- the local Postgres behind a TCP proxy that delays every database reply by 1.2 s, which gives a wide in-flight window without changing app code;
- route `/api/platform/stats`. It uses the same `cached()` function as the market routes; market routes add only the shared edge layer.

**Steps:**
1. Request A starts a cold load.
2. Request B asks for the same key 1.5 s later.
3. A's client disconnects at 3 s.

| Build | B result | What it shows |
|---|---|---|
| Old `8942f77`, 2 trials | 200 after 3.37–3.47 s, finishing together with A's load | B awaited **A's** in-flight promise: the condition BUG-008 depends on |
| New `d95e9cb`, 3 trials | 200 after 4.87 s each, a full load of its own | B no longer depends on A |

**Why the failure was not reproduced:** the local runtime did **not** cancel A when its client disconnected. A logged "200 OK (4965ms)". So the BUG-008 failure (B fails when A is cancelled or killed) was not reproduced locally, and local workerd does not enforce the 10 ms CPU limit, so a kill cannot be simulated either.

### Production trials (read-only)

Route `/api/market/search` with a unique query each time. B started 30–90 ms after A; A was aborted 40 ms after B. Each request carried an `x-qa-trial` header, and Workers Logs were read afterwards (workflow run 50076108107).

- **12 trials with abort:**
  - A reached the Worker and was **cancelled in flight in 3 trials** (outcome `canceled`). In the other trials the abort came before A reached the Worker.
  - In those 3 trials, B returned 200 twice. Once it returned 502 "jupiter is unavailable (rate limited)".
  - In one more trial, A finished (with that same 502) before its abort.
  - No 500 or internal error.
- **12 control trials without abort:** A returned 200 12/12. B returned 502 "rate limited" in 4/12. So the 502 is Jupiter's limit, not BUG-008.

**Conclusion:** the mechanism change is confirmed. The failure was not reproduced before or after the fix, and production gives no way to know whether A and B ran in the same isolate. **BUG-008 is not declared verified.**

### BUG-019 (new, P4): near-simultaneous identical upstream requests are not de-duplicated

**Observation:**
- With the BUG-008 fix, two requests for the same uncached key each call the provider.
- In the control trials, the second identical search within about 100 ms was rate-limited by Jupiter in 4 of 12 cases, and the user got HTTP 502.
- Before the fix, requests on the same isolate shared one call. Across isolates, nothing changes.

**Impact:**
- limited to a cold key (the shared edge cache and stale values cover most market lists);
- most visible on search with a new query.

**Proposed fix (not made in this phase):** a short client-side debounce, or retrying once on a provider 429. Owner decision.

## 4. BUG-002 — error 1102: cause, with evidence

### Official limits

From Cloudflare's documentation source, `cloudflare/cloudflare-docs` at commit `61f22fcce5c0`; `developers.cloudflare.com` is not reachable from this session.

| | Workers Free | Workers Paid |
|---|---|---|
| CPU per HTTP request | 10 ms | default 30 s, up to 5 min |
| CPU per Cron Trigger | 10 ms | default 30 s |
| Requests | 100,000 per day | 10 M per month included, then $0.30 per million |
| CPU billing | — | 30 M CPU-ms per month included, then $0.02 per million |
| Price | $0 | $5 per month minimum |

How the limit is enforced, in Cloudflare's own words:
- "Each isolate has some built-in flexibility to allow for cases where your Worker infrequently runs over the configured limit. If your Worker starts hitting the limit consistently, its execution will be terminated according to the limit configured."
- Another page describes "a mechanism in the Workers runtime that allows rollover CPU time for requests below the CPU limit".
- The same docs say that server-side rendering and authentication "typically use 10-20 ms".
- Error 1102 is the `exceededCpu` / `exceededResources` outcome.

### Measured

Workers Logs, 2026-12-10 14:18 → 12-17 14:15 UTC: 55,189 invocations, every one logged (head sampling 1). The diagnostics are read-only: `scripts/diag-cf-analytics*.mjs`, runs 50071553619 and 50073501525.

| Measure | Value |
|---|---|
| Invocations killed (exceededCpu) | 2,242 of 55,189 (4.1 %) |
| CPU of killed invocations | p50 10 ms, p90 50 ms |
| Kills at ≤ 15 ms CPU | 1,611 of 2,242 |
| Successful invocations above 15 ms in the same kill windows | 3,560 |
| Successful **fetch** CPU | p50 9 ms, p90 55 ms, p99 349 ms, max 1,003 ms |
| Successful fetches above 10 ms (allowed by the flexibility) | 37.5 % |
| Successful **cron** CPU | p50 151 ms, p90 450 ms, max 1,304 ms |
| Successful cron runs above 10 ms | 98.4 % |
| **CPU share: cron every minute** (copy automation + webhooks) | **49.9 %** (10,077 runs) |
| **CPU share: cron every 5 minutes** (price alerts, monitor, curves) | **19.1 %** (2,016 runs) |
| CPU share: all user-facing requests | 31.0 % |
| Cron runs killed | every-minute 536 / 10,077 (5.3 %); every-5-min 31 / 2,016 (1.5 %) |
| Invocations above 100 ms (mostly fresh isolates) | 20.4 % of invocations, using 80.7 % of all CPU |

Other fetch hot spots:
- `/api/csp-report` uses p50 94 ms per report (2.6 % of all CPU);
- `/api/launchpad/curves/<address>` uses p50 25 ms and has a 21.7 % kill rate.

**Who was killed:**

| Source | Requests | Killed |
|---|---|---|
| Real browsers and verified bots | 12,274 | **12 (0.1 %)** |
| Test tools (headless browsers, scripts, curl, load tests run during QA) | 30,822 | 1,663 (5.4 %) |
| Cron jobs | 12,093 | 567 (4.7 %) |

**What does *not* explain the kills:**
- **Concurrency.** Killed requests started with fewer other requests in flight (p50 0, p90 2) than successful ones (p50 1, p90 3).
- **Load in the same minute.** The kill rate is highest in the quietest minutes (8.5 % of invocations in minutes using under 200 CPU-ms). The worst cron-only bursts are in quiet hours: 5–15 minutes in which 37–75 % of cron runs are killed, with no user traffic at all.

### Interpretation (supported by the data, not a proven mechanism)

- The Free plan's 10 ms is below what this application needs: half of all user requests are at 9 ms or more, and the cron jobs use 15 times the limit.
- Cloudflare tolerates this "infrequently", per isolate. Once an isolate is "consistently" over the limit, it kills requests at the 10 ms mark, whatever their size. That is why cheap requests die while large ones pass.

### Code vs infrastructure

- **Infrastructure: the main cause.**
  - With the Paid plan's 30 s default, none of the 2,242 kills of the last 7 days would have happened. The largest invocation used 1,304 ms, 23 times below the limit.
  - Current usage is about 7,900 invocations and 544,000 CPU-ms per day, roughly 240 k requests and 16 M CPU-ms per month. Both are inside the Paid plan's included amounts, so the expected bill is the $5 minimum. This is an estimate from 7 days that include QA load.
- **Code: a real, measurable contributor, not enough on its own.**
  - The every-minute cron runs the full Next.js handler and Prisma for two jobs, usually with little or nothing to do. It uses half of all CPU and suffers a quarter of all kills.
  - A second measurement (§5) shows that even a warm every-minute run uses 20–46 ms (p10–p50), two to four times the limit; runs on a fresh isolate use 230–440 ms. Running the jobs without the Next.js handler, skipping runs with no due work, or running less often would cut the CPU, but none of them was shown to get under 10 ms, and running less often changes copy-trading behaviour. No cron change was made.
  - User requests cannot realistically be brought under 10 ms. The median is already 9 ms, 37.5 % are above 10 ms, and the earlier attempt (steps 3+4) was rolled back.
  - Code changes alone would reduce the kills, not remove them.
- **Test traffic:** 74 % of the kills came from QA tools during this week's load tests. Real browser traffic saw 0.1 %.

**Status:** BUG-002 stays **OPEN**. The cause is now characterised with complete logs; the decision belongs to the owner. Later the same day the final report ([BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md)) found that the every-minute job has had 0 kills since 8e0ca93 went live (2026-12-16 ~23:10 UTC).

## 5. Second pass (same day): remaining bugs

Asked by the owner after the report above: "take the remaining tasks and bugs". Nothing was deployed. BUG-009 waits for
the owner's secret.

### BUG-019 — fixed on the branch, checked locally

- **Fix:** see [BUG_REGISTER.md](BUG_REGISTER.md#bug-019--identical-upstream-requests-not-de-duplicated-after-the-bug-008-fix-p4).
  A request that finds another request loading the same key waits for the value while the other request shows signs of
  life. It never awaits the other request's promise, so BUG-008 stays fixed.
- **The first version failed its own check.** In local workerd with a slow database, the second request waited out a
  fixed 3 s, then loaded the key anyway: 8 queries instead of 4. It was replaced the same hour.
- **Final version, local workerd:** the second request finished with the first (4.88 s), and the pair made 4 database
  queries, the same as a single request. Same result in 3 of 3 runs.
- **Not verified in production**, because that needs a deploy. After an approved deploy, the BUG-008 production trial
  script in control mode should show no 502 on the second request.

### BUG-006 — fixed and verified on Devnet

- Run [50083086010](https://github.com/shahrozrzm/OZRAN/actions/runs/50083086010) ended with "EXECUTOR RUN OK".
- The script now meets the pre-buy screens (0.6 SOL pool; it waits until the pool is 10 minutes old). The screens are unchanged.
- All 12 transactions of the run were read back from Devnet: finalized, no error.

### BUG-002 — what the background jobs do and cost

Read-only Workers Logs analysis, `MODE=cron` (runs 50081219819, 50081648035, 50082104727, 50082667532).

- **What runs every minute:**
  - copy automation (configured on Devnet by the owner): 0 active automations in 8,088 runs, 1 in 943 runs, "off" in 490 runs (paused or not configured at the time); in 7 days it sent 2 Devnet trades and confirmed 2;
  - webhook deliveries: 0 due in every run.
- **Webhook job:** it logged in only 1,309 of about 9,500 every-minute runs. That is not a fault: the job was added on 2026-12-16 at 16:41 (5bb882d), and since then it has logged in every run.
- **CPU per every-minute run** (successful runs, last 72 h):

  | Jobs in the run | Runs | p10 | p25 | p50 | p75 | p90 |
  |---|---|---|---|---|---|---|
  | copy automation only (before 12-16 16:41) | 2,700 | 96 | 109 | 151 | 326 | 418 |
  | copy automation + webhooks (since) | 1,313 | 20 | 24 | 46 | 229 | 437 |

  The drop comes from the CPU work deployed on 12-16, not from the webhook job. The spread is two-humped: a warm isolate uses 20–50 ms, a fresh isolate 230–440 ms.
- **Every five minutes** (price alerts, monitor, curves): p50 420 ms, p90 679 ms.
- **Conclusion:** even the cheapest every-minute run is twice the Free plan's 10 ms. A code change can lower the cost but was not shown to get under the limit. No code change was made for BUG-002; it stays an owner decision.

### Backup failures now raise an issue (BUG-009 follow-up)

Five daily backup failures went unnoticed because GitHub emails a failed scheduled run only to the account that last
changed its schedule. A failed scheduled backup now opens a "Database backup failed" issue (dc9e5d4), or comments on the
open one. The issue holds only the run link. Scheduled workflows run from the default branch, so this takes effect with
the next approved deploy.

### Deploy candidate (deployed later the same day; see §6)

- Branch `claude/stability-fixes` = the live code d95e9cb plus four cherry-picked commits:
  - BUG-019: two commits;
  - BUG-006 script;
  - backup alert.
- Checks on that branch:
  - TypeScript: clean;
  - ESLint: clean;
  - translation check: 0 problems;
  - unit and integration tests, run as the deploy gate runs them (program binaries fetched for the LiteSVM tests): 679 passed, 1 skipped;
  - OpenNext Cloudflare build: succeeds;
  - local workerd check: above.
- It contains no other code from `claude/live-qa` or this branch (no diagnostics, no steps 3+4).

## 6. Deployment of the stability fixes and production check

- **Approval and deploy:** the owner approved. `claude/ozran-build` was fast-forwarded to 660074f, and the build went live at 15:53 UTC (Cloudflare version `6d530267`). Details and the rollback plan are in [BUG_REGISTER.md](BUG_REGISTER.md#production-deployment-2-2026-12-17-stability-fixes).
- **Checks after the deploy:**
  - gate, smoke test and browser matrix passed;
  - health shows the new build with Mainnet off;
  - all six locales and the main APIs answer;
  - the first hour of Workers Logs has 0 kills and 0 exceptions.
- **BUG-019 in production after deployment 2: not verified as fixed.**
  - In about 20 of 24 trial pairs, the two requests ran in different isolates, where waiting in memory cannot help.
  - Rate-limited second requests: 4 of 12 before, 3 of 24 after. That difference is within chance.
- **Follow-up fix:** a single retry of a rate-limited GET (9d9bb9f), which works across isolates.
  - The owner approved it separately, and it was deployed at 16:33 UTC (ba7b6e9, Cloudflare version `c94adeec`). The gate, smoke test, browser matrix and live checks passed.
  - In 48 trial pairs after the deploy, 3 of 96 requests failed. With no retry, 9 of 72 failed (p = 0.03).
  - Four retries were visible from wall time. Three of them still failed, because Jupiter rate-limited the second attempt too.
  - **Result: reduced, not fixed.** Details are in [BUG_REGISTER.md](BUG_REGISTER.md#bug-019--identical-upstream-requests-not-de-duplicated-after-the-bug-008-fix-p4).
- **BUG-008:** in 12 trials where the first request was aborted by the client, there was no 500 and every second request returned 200. Only one of those first requests was actually cancelled inside the Worker, so BUG-008 stays **not verified**.

---

## Answers

1. **What was actually tested?**
   - BUG-005: three Devnet creations with real transactions through the real wizard on the production code, locally; recovery, receipts and My Tokens were checked.
   - BUG-008: the old-vs-new mechanism locally, and 24 production trials read back from Workers Logs.
   - BUG-002: 7 days of complete Workers Logs, 15 days of analytics and the official limits.
   - BUG-009: the run history, then (after the owner set the secret) a real backup and a restore drill.
   - Second pass (§5): BUG-019 fix in local workerd; BUG-006 on Devnet; what the background jobs do and cost.
2. **What succeeded or failed?**
   - BUG-005: all three scenarios succeeded.
   - BUG-008: the mechanism changed as intended, but the failure was not reproduced.
   - BUG-009: after the secret was set, the first run failed on a comparison-order bug. It was fixed, and then the backup and the restore drill passed.
   - BUG-002: cause characterised.
   - New BUG-019 found, then fixed on the branch (local check passed; the first version failed its check and was replaced).
   - BUG-006: fixed and verified on Devnet.
3. **What remains unverified?**
   - ~~BUG-009: the first scheduled nightly run (02:17 UTC) after the fix.~~ Observed 2026-12-18: run 50254711856 passed (started 08:12 UTC, late as BUG-020 describes). The "backup failed" issue step has not fired for real yet.
   - BUG-005: with a real Phantom extension, and scenario B on production (A2 was verified on the production Worker).
   - BUG-008: in any environment.
   - BUG-019: a full fix. The retry lowered the production error rate (3/96 vs 9/72), but 3 of 4 retries still failed.
   - BUG-002: the exact Cloudflare enforcement algorithm (only its documented behaviour), and whether a cron rewrite would reduce user-facing kills (cron and user requests may run in different isolates).
4. **Is the Paid plan really necessary?**
   - For a small invited group with light use: **not strictly**. Real browser traffic saw 0.1 % 1102 errors last week.
   - The background jobs, however, miss 1.5–5.3 % of runs, and any burst of use (many testers at once, a crawler) brings windows where 10–60 % of requests fail for minutes.
   - The Paid plan would remove the CPU kills completely at the current volume for about $5 a month. A cron rewrite would reduce them but not remove them.
   - **Recommendation (updated in [BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md) §5):** since 8e0ca93 the every-minute job has had 0 kills and real browsers 0 kills in 24 h. For a small group using the site at different times, the Free plan with guard rails is workable; for testers online at the same time, a test that must not be interrupted, a larger group, a public beta or Mainnet, the Paid plan ($5 per month at the measured volume). Purchase decision is the owner's.
5. **Is the version ready for a limited test group?**
   - **BUG-009 is cleared:** verified backups and a restore drill exist, and the fix is deployed. Only the first scheduled run is still to be seen.
   - It can now go to a limited **Devnet** test group if the owner either upgrades the plan or accepts the measured BUG-002 error rate.
6. **What risks remain?**
   - Backups: the fix is deployed; the first scheduled run is not yet observed.
   - 1102 bursts and missed background-job runs (P1, BUG-002).
   - BUG-005: recovery depends on the 5-minute cron, which BUG-002 kills in some runs; a killed run delays recovery by 5 minutes.
   - BUG-008 unverified.
   - BUG-019: reduced in production (in-isolate wait and retry deployed), not fixed.
   - The platform is not declared bug-free.

## Files and runs

- **Workflows (read-only):**
  - `.github/workflows/production-analytics.yml` with `scripts/diag-cf-analytics.mjs` and `scripts/diag-cf-analytics-full.mjs`;
  - `.github/workflows/db-restore-drill.yml`.
- **Runs:** 50071037321 (probe), 50071553619 and 50073501525 (full analysis), 50076108107 (trial outcomes).
- **BUG-002 final report:** [BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md), runs 50178795933, 50180013868, 50180809869, 50181066004 and 50181557463.
- **QA scripts:** kept in the session scratchpad, not committed. They hold test-wallet paths:
  - BUG-005 Devnet wizard driver;
  - BUG-008 delay proxy and trial scripts.
