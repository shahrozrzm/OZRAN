# Bug register — full-scale engineering audit (2026-12-17)

Branch `claude/live-qa`. Audit baseline: commit 46468fb. Production at audit time: build `8942f77f8100`
(Cloudflare version `ce9a5220`, code identical to f75e718). The fixes marked "deployed" went live on 2026-12-17 at
12:50 UTC in build `d95e9cb7023d`; see [Production deployment](#production-deployment-2026-12-17).
Older entries (BUG-001…BUG-008) keep their history in [BUG_TRACKER.md](BUG_TRACKER.md).

## Severity scale

| Level | Meaning |
|---|---|
| P0 | Active loss of funds, security breach, or total outage. **None found.** |
| P1 | Severe availability problem or risk of losing data |
| P2 | Wrong or missing financial/user records, or user-visible failures, in a main workflow |
| P3 | Authorization gap with limited reach, misleading reporting, visible defect |
| P4 | Minor: rare edge case, logging, robustness |

## Summary

| ID | Sev. | Title | Status |
|---|---|---|---|
| BUG-002 | P1 | Cloudflare error 1102 (Free plan CPU limit) under sustained load | **Root cause confirmed; external limitation documented; awaiting owner choice** ([BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md) §8, 2026-12-18): cold start 215–950 ms, warm 8–45 ms, the jobs' own work 14–45 ms, against a 10 ms limit; 1 kill in 6,272 invocations in 24 h (a merged cron run before the split), 0 user-request kills in 32 h, 0 cron kills since the split. No code change (none removes the limit). Owner: accept as a Free-plan limitation for the small Devnet group, or Paid ($5/month) |
| BUG-009 | P1 | Daily database backup has never succeeded: `BACKUP_PASSPHRASE` secret not set | Partly fixed: secret set by the owner 2026-12-17; second cause (comparison order) fixed in fefa442 (27d920d on `claude/stability-fixes`); **first backup succeeded and restore drill passed** (runs 50170182813, 50170345638); 27d920d deployed 22:24 UTC (deployment 4) and a backup from the default branch passed (run 50171109335); **first scheduled run observed 2026-12-18** (run 50254711856: 64 tables, 721 rows, restore test and decrypt check OK) |
| BUG-005 | P2 | Token created on chain is not recorded if the tab closes after signing | **VERIFIED** (owner accepted 2026-12-17). FIXED, deployed (d95e9cb); verified on the production Worker 2026-12-17 (Devnet, page closed after broadcast, recovered by the production cron, recorded once); real Phantom not tested |
| BUG-008 | P2 | Market cache shared in-flight promises across requests (one killed request → 500s for others) | FIXED, deployed (d95e9cb); **not verified** (failure not reproduced locally or in production) |
| BUG-010 | P3 | RESTRICTED accounts could still edit, submit and launch launchpad projects | FIXED (7a6bc01), deployed (d95e9cb) |
| BUG-011 | P3 | Fee reconciliation reported RPC errors as missing receipts (false security audit entries) | FIXED (6e23180), deployed (d95e9cb) |
| BUG-014 | P3 | Launch edit on an approved project could stay public without review | FIXED (71efe46), deployed (d95e9cb) |
| BUG-017 | P3 | A failed token-creation check could overwrite another user's transaction record | FIXED (6b053a3), deployed (d95e9cb) |
| BUG-007 | P3 | Two translation keys missing in all 6 locales; checker could not see it | FIXED (1f3646c), deployed (d95e9cb) |
| BUG-013 | P4 | Web push cached a failed VAPID key import for the life of the instance | FIXED (730b466), deployed (d95e9cb) |
| BUG-015 | P4 | One fee payment can be counted for two creations in a crafted transaction; second creation stuck | FIXED (6b053a3), deployed (d95e9cb) |
| BUG-016 | P4 | Four errors silently ignored (cron sync, sale mirror, two alerts) | FIXED (2133b11), deployed (d95e9cb) |
| BUG-018 | P4 | Transaction Center listed every recorded token creation twice | FIXED (d4ee1c3), deployed (d95e9cb) |
| BUG-019 | P4 | Near-simultaneous identical upstream requests are no longer de-duplicated; the second is often rate-limited (502) | Partly fixed: in-isolate wait deployed 2026-12-17 15:53 (660074f); 429 retry deployed 16:33 (ba7b6e9). Trial failures fell from 9/72 to 3/96; real traffic since: 0 × 502 in 146 market requests (low volume). Remaining cause: Jupiter's free-tier rate limit (external). A failed search showed "No results": display fix **deployed** 2026-12-19 04:41 UTC (`03a8fbf`, owner-approved release); its 4 e2e tests pass against the live site |
| BUG-020 | P3 | GitHub starts scheduled workflows hours late or drops them: uptime monitor 19 of about 806 runs since 12-10; nightly backup 5.9–19.4 h late (every day, 6 of 6) | **Cause confirmed: GitHub scheduler** (runs start instantly once created; the delay is in creating the event; documented by GitHub). No user-facing impact: all user-facing jobs run on Cloudflare Cron Triggers, on time. Guard test merged and deployed with the 2026-12-19 release (`6c255d2`). Owner option: external free uptime monitor |
| BUG-022 | **P0** | Production database down since 2026-12-22 about 02:45 UTC (Neon Free monthly compute used up) | **OPEN in production**; fix `d76bbce` on `claude/master-overhaul`, not deployed |
| BUG-006 | P4 | Devnet evidence script seeds less liquidity than the executor's safety screen needs | FIXED (51d2684), verified on Devnet (run 50083086010); deployed (660074f) |

Fixed earlier and not re-opened: BUG-001 (deployed), BUG-003, BUG-004 (tests).

## Production deployment (2026-12-17)

Approved by the owner ("Deploy the fixes"). Only the ten fix commits were deployed. They were cherry-picked (`-x`) onto
the live production code (8942f77, whose code equals f75e718). Left out on purpose: the BUG-002 steps 3+4 code (rolled
back earlier today), the diagnostics workflow and scripts, and the docs.

| Fix | Branch commit | Production commit |
|---|---|---|
| BUG-007 | 1f3646c | ce7a5a2 |
| BUG-010 | 7a6bc01 | 4dc3649 |
| BUG-011 | 6e23180 | ebe83b8 |
| BUG-014 | 71efe46 | 5424666 |
| BUG-008 | 89b9490 | ab8bca3 |
| BUG-013 | 730b466 | f1cfff7 |
| BUG-016 | 2133b11 | a9f94e5 |
| BUG-015 + BUG-017 | 6b053a3 | c52f04a |
| BUG-005 | c9292b3 | 5ccf3d9 |
| BUG-018 | d4ee1c3 | d95e9cb |

- **Checks on the deploy commit before the push (local):**
  - types and lint: 0 errors;
  - i18n: 0 problems;
  - vitest: 125 files, 672 passed, 1 skipped (the two steps-3/4 test files are not in this commit);
  - build: 0 warnings;
  - Playwright Chromium, desktop and mobile: 226/226.
- **Deploy:**
  - push at 12:45 UTC (fast-forward 8942f77..d95e9cb on `claude/ozran-build`);
  - run 50055944813 succeeded: CI checks, "No pending migrations to apply", Worker startup 21 ms, smoke test;
  - Cloudflare version `6d2673ae`;
  - `/api/health` reported build `d95e9cb7023d` with `mainnetEnabled: false` at 12:50:55 UTC;
  - Browser matrix (Firefox, WebKit) run 50055944848 succeeded.
- **Not changed:** no database migration, no secret or configuration change. Mainnet is still disabled. No rollback was
  needed or done.

### Production evidence

| Check | Time (UTC) | Result |
|---|---|---|
| Baseline on the old build 8942f77 (`prodcheck.cjs`) | 12:44 | 137 requests, 0×1102. The wallet sign-in failed: verify hit 1102. |
| BUG-007: `/app/launchpad/curves/new` and `/fa/…` | 12:53 | 200, no raw key in the HTML. Not conclusive: that part of the form renders in the browser. |
| BUG-008: 8 parallel requests each to `/api/platform/stats`, `/network` and `/transparency` | 12:53 | 24/24 returned 200 |
| `prodcheck.cjs` #1, right after the deploy and the parallel requests | 12:53–12:54 | 137 requests, 9×1102 in one burst at the end; the sign-in also hit 1102 |
| `prodcheck.cjs` #2, after a quiet gap | 13:08–13:09 | 137 requests, 2×1102 (both on `/api/me`). Full wallet sign-in OK: challenge, verify, 4 signed-in routes 200, logout. Cross-origin request refused with 403. |
| Tail 50057158398 (600 s, new version only) | 12:52–13:02 | 119 events, 2 exceededCpu (cpu 10 ms each). No error or warning logs. 12 cron runs ok, including the monitor runs with the BUG-005 recovery. |
| Tail 50059972210 (420 s) | 13:07–13:15 | 95 events, 2 exceededCpu on `/api/me` (cpu 13 and 10 ms). No error or warning logs. 8 cron runs ok. |

### What the evidence shows, and what it does not

- **The 1102 errors match BUG-002 and do not point to the fixes:**
  - the killed requests used 10–13 ms CPU, the same burst pattern as on the old build;
  - CPU per route is close to the old build: `/api/me` p50 6–7 ms, p90 187–198 ms, against 7 / 149 ms before;
  - the p90 includes cold starts, and comparisons taken minutes apart are not reliable (BUG-002).

  This is a reading of the data, not proof.
- **The tail is lossy under load.** It recorded 2 of the 9 killed requests of check #1. A missing event in the tail does
  not prove the event did not happen.
- **BUG-008:** no 500 from a shared promise was seen. No request on a market route was killed during the checks, so
  the fix's effect in production is **not verified**.
- **BUG-005:**
  - the monitor runs that include the recovery finished ok, with no error log;
  - the tail summary shows only errors and warnings, so the recovery report itself was not seen;
  - no creation needed recovering;
  - **not yet tested end to end** with a real wallet and the page closed (no transaction was sent in this audit).
- **BUG-002** stays OPEN.

---

## Production deployment 2 (2026-12-17, stability fixes)

Approved by the owner ("اره", meaning "yes", to "publish `claude/stability-fixes` to the live site?").
- **What went out:** `claude/ozran-build` fast-forwarded d95e9cb → 660074f at 15:44:52 UTC. That is the live code plus four commits:
  - BUG-019: in-isolate wait;
  - BUG-006: evidence script;
  - backup failure alert.

  Diff: 4 files (`src/lib/market/cache.ts`, its tests, the evidence script, `db-backup.yml`).
- **Deploy:** run [50092286713](https://github.com/shahrozrzm/OZRAN/actions/runs/50092286713):
  - the gate (types, lint, translations, unit and integration tests) passed;
  - Cloudflare version `6d530267`, startup 15 ms;
  - the post-deploy smoke test passed.
- **Browser matrix:** run 50092286458 (Firefox and WebKit) passed.
- **Live checks (15:53–15:57):**
  - `/api/health` reports build `660074ff4301` and `mainnetEnabled: false`;
  - `/api/status` reports database, storage, Devnet RPC and Mainnet RPC as operational;
  - home pages in all 6 locales return 200;
  - the main APIs return 200, and `/api/me` returns 401 when signed out.
- **Workers Logs, first hour** (run 50094904137): 171 invocations, 0 killed, 0 exceptions, 1 cancelled (a QA trial request aborted on purpose).
- **Rollback, if needed:** a revert commit of 660074f..d95e9cb pushed to `claude/ozran-build`. Not needed so far.

## Production deployment 3 (2026-12-17, 429 retry)

Approved separately by the owner ("اره منتشر کن", meaning "yes, publish it", to "publish the 429 retry fix ba7b6e9 to the live site?").
- **What went out:** `claude/ozran-build` fast-forwarded 660074f → ba7b6e9 at 16:25:11 UTC. One commit, 2 files:
  `src/lib/market/http.ts` and its new test `tests/unit/market-http-retry.test.ts`.
- **Deploy:** run [50100602837](https://github.com/shahrozrzm/OZRAN/actions/runs/50100602837):
  - the gate passed;
  - Cloudflare version `c94adeec`, startup 18 ms, bundle 31.8 MB (6.8 MB gzip);
  - the smoke test passed on its first attempt.
- **Browser matrix:** run 50100602843 (Firefox and WebKit) passed.
- **Live checks (16:35):**
  - `/api/health` reports build `ba7b6e94f85c` and `mainnetEnabled: false`;
  - `/api/status` reports database, storage, Devnet RPC and Mainnet RPC as operational;
  - home pages in all 6 locales, `/app/market`, `/app/launchpad`, `/status` and `/fees` return 200;
  - `/api/market/search` and `/api/market/trending` return 200, and `/api/me` returns 401 when signed out.
  - `/app/scanner` returns 404. It has no page of its own (only `/token` and `/wallet` under it) and never had one, so this is not a regression.
- **Workers Logs, 15:40–16:39 UTC** (run 50103739442, both stability builds):
  - 285 invocations, 0 killed, 0 exceptions;
  - 1 cancelled: an earlier QA trial request, aborted on purpose;
  - version `c94adeec`: 130 invocations in its first ~6 minutes (mostly the QA trials), 0 killed.

  This is a short window. It does not change the BUG-002 finding: scheduled runs still use more than the 10 ms Free-plan CPU limit (p50 42 ms) and succeeded this hour.
- **BUG-019 trials after this deploy:** see the BUG-019 section.
- **Rollback, if needed:** a revert commit of ba7b6e9 pushed to `claude/ozran-build`. Not needed so far.

## Production deployment 4 (2026-12-17, backup script fix)

Approved separately by the owner ("Deploy backup fix", answering "deploy the backup script fix 27d920d to the main branch?").
- **What went out:** `claude/ozran-build` fast-forwarded ba7b6e9 → 27d920d at 22:16:57 UTC. One commit, one file:
  `scripts/db-backup.sh` (the BUG-009 comparison-order fix). No app code.
- **Deploy:** run [50171048552](https://github.com/shahrozrzm/OZRAN/actions/runs/50171048552):
  - the gate passed;
  - Cloudflare version `b6d9feb5`, startup 17 ms;
  - the smoke test passed on its first attempt.
- **Browser matrix:** run 50171047043 passed.
- **Live checks (22:24):**
  - build `27d920dca049`, `mainnetEnabled: false`;
  - all `/api/status` checks operational;
  - 6 locale home pages, `/app/market`, `/app/launchpad` and `/status` return 200;
  - the market APIs return 200, and `/api/me` returns 401.
- **Backup from the default branch:** run [50171109335](https://github.com/shahrozrzm/OZRAN/actions/runs/50171109335), the same branch and script the
  nightly schedule uses: 64 tables, 711 rows, encrypted, decrypt check OK.
- **Rollback, if needed:** a revert commit of 27d920d. Not needed so far.

## Production deployment 5 (2026-12-18, BUG-002 options 2 and 7, split off)

Approved separately by the owner ("اره Deploy اول رو انجام بده", "yes, do the first deploy"). This approval covered
deploy 1 only. Switching `CRON_SPLIT` on (deploy 2) needs a new approval.
- **What went out:** `claude/ozran-build` fast-forwarded 27d920d → 7db3c72. Two commits:
  - 61b30c1: option 7, `GET /api/health` liveness answered by the Worker entry without Next.js;
  - 7db3c72: option 2, two extra Cron Triggers for the monitor and the curve upkeep, behind `CRON_SPLIT` (not set, so off).
  - No database migration. No change to keys, financial settings, Mainnet or DNS.
- **Deploy:** run [50223554489](https://github.com/shahrozrzm/OZRAN/actions/runs/50223554489):
  - the gate passed (types, lint, translations, unit and integration tests);
  - the four schedules were deployed with the code at 04:23:38 UTC;
  - Cloudflare version `d0231d1e`, startup 16 ms;
  - the smoke test passed on its first attempt (build `7db3c727c46f`, database and Devnet RPC operational).
- **Browser matrix:** run 50223554499 passed.
- **Post-deploy checks (read-only, 04:45–04:48 UTC):**
  - **Schedules registered:** run [50227059715](https://github.com/shahrozrzm/OZRAN/actions/runs/50227059715)
    (`MODE=schedules`): one Worker, `ozran`, with 4 triggers (`* * * * *`, `*/5 * * * *`, and the minute lists
    `1,6,…,56` and `2,7,…,57`). 4 triggers on the account; the Free plan allows 5.
  - **Scheduled jobs, last hour (split off):** run [50227222617](https://github.com/shahrozrzm/OZRAN/actions/runs/50227222617) (`MODE=cron`, 79 invocations):

    | Trigger | Runs | Outcome | Jobs logged per run | CPU p50 / p90 (ms) |
    |---|---|---|---|---|
    | `* * * * *` | 60 | all ok | copy-automation + webhooks | 24 / 364 |
    | `*/5 * * * *` | 12 | all ok | price-alerts + monitor + curves | 472 / 802 |
    | minutes `1,6,…,56` | 4 | all ok | none (switch off, as designed) | 0 / 0 |
    | minutes `2,7,…,57` | 3 | all ok | none (switch off, as designed) | 0 / 0 |

    Every 5-minute run of the hour logged all three jobs with status 200, including the runs after the deploy. The
    two new triggers fire and do nothing, as designed with the switch off.
  - **`/api/health` CPU in production:** run [50227213784](https://github.com/shahrozrzm/OZRAN/actions/runs/50227213784) (`MODE=trials`).
    Six single requests, 3 s apart, tagged `x-qa-trial: h1…h6` (not a load test):

    | Request | Status | CPU ms | Wall ms | Version |
    |---|---|---|---|---|
    | h1 | 200 | 2 | 3 | d0231d1e |
    | h2 | 200 | 2 | 2 | d0231d1e |
    | h3 | 200 | 1 | 1 | d0231d1e |
    | h4 | 200 | 0 | 0 | d0231d1e |
    | h5 | 200 | 0 | 0 | d0231d1e |
    | h6 | 200 | 1 | 2 | d0231d1e |

    The body reports build `7db3c727c46f` and `mainnetEnabled: false`. Before this deploy the same route cost p50 8–9 ms
    through Next.js. Six requests are a small sample, but each one stayed at or under 2 ms.
- **Not measured yet:** the CPU of each 5-minute job on its own. That needs deploy 2 (switch on).
- **Rollback, if needed:** revert commits of 7db3c72 and 61b30c1 pushed to `claude/ozran-build`; the 27d920d code is
  then redeployed. Not needed so far.

## Production deployment 6 (2026-12-18, cron split on)

Approved separately by the owner ("اره Deploy دوم رو انجام بده", "yes, do the second deploy").
- **What went out:** `claude/ozran-build` fast-forwarded 7db3c72 → 16067ef. One commit:
  - `"CRON_SPLIT": "on"` in `wrangler.jsonc` vars;
  - the cron-plan test now requires the split on;
  - one comment.

  No database migration. No change to keys, financial settings, Mainnet or DNS.
- **Checked before the push:**
  - full test suite: 128 files, 699 passed, 1 skipped; `tsc` and eslint clean;
  - local workerd, with the switch read from `wrangler.jsonc`: each trigger ran exactly its own job, and `1-59/5` ran nothing.
- **Deploy:** run [50228398335](https://github.com/shahrozrzm/OZRAN/actions/runs/50228398335):
  - gate passed; no pending migrations;
  - `env.CRON_SPLIT ("on")` in the upload; the 4 schedules deployed at 05:02:26 UTC;
  - Cloudflare version `40f5fd91`;
  - smoke test passed on its first attempt (build `16067efbac99`, database and Devnet RPC operational).
- **Browser matrix:** run 50228398305 passed.
- **Post-deploy checks (read-only):**
  - run [50229260631](https://github.com/shahrozrzm/OZRAN/actions/runs/50229260631): the same 4 triggers;
  - run [50231261251](https://github.com/shahrozrzm/OZRAN/actions/runs/50231261251) (05:04–05:19 UTC): price-alerts on
    `*/5`, monitor on minutes `1,6,…`, curves on minutes `2,7,…`; each 3 times, all ok with status 200.
- **CPU per job (p50, 3 runs each):**
  - price-alerts 289 ms;
  - monitor 321 ms;
  - curves 363 ms (one run 22 ms).

  Before the split, one invocation for all three cost ~470 ms. The largest invocation is about a quarter to a third
  lower, but total cron CPU roughly doubled (~970 ms per 5 minutes). Likely reason: each invocation now pays its own
  start-up cost. Whether this lowers or raises 1102 kills is not known yet; the daily check counts kills per trigger.
  Details: [BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md) §7 "Deploy 2 results".
- **Rollback, if needed:** set `CRON_SPLIT` to anything but "on" (or revert 16067ef) and deploy, with the owner's approval.
  All three jobs then go back to the 5-minute trigger. Not needed so far.

## Production deployment 7 (2026-12-18, site texts)

Approved by the owner ("اره منتشر کن", "yes, publish it") after the owner asked for the site texts to be brought up to date.
- **What went out:** `claude/ozran-build` fast-forwarded 16067ef → d91f9f3. One commit, texts and their tests only:
  - six locale files;
  - `src/lib/roadmap.ts`;
  - the roadmap unit and e2e tests.

  No logic, schema, key, financial-setting, Mainnet or DNS change.
- **Changes on the site:**
  - **Roadmap (reviewed 2026-12-18):**
    - foundation is now "partial", with the honest error-1102 note. It had read "completed / maintenance only".
    - backups is now "partial". It had read "blocked: secrets not set". Backups and a restore of the real backup passed
      on 2026-12-17; the first scheduled nightly run is not yet observed.
    - token creator: a page closed after signing is now recovered (BUG-005).
    - observability: notes that GitHub runs the scheduled uptime check far less often than set (BUG-020).
    - Mainnet: needs nightly backups proven on schedule.
  - **FAQ and Getting started:** Mainnet is switched off for now. They used to read as if Mainnet could be selected.
  - **Token Creator guide:** the closed-page recovery.
  - **About:** liquidity locks and vesting are held by OZRAN's on-chain program on Devnet. The old text said OZRAN
    does not lock liquidity.
- **Checked before the push:**
  - translation check: 4,322 keys, 0 problems;
  - `tsc` and eslint clean;
  - full test suite: 128 files, 699 passed, 1 skipped;
  - roadmap e2e spec in Chromium: 4 of 4 passed.
- **Deploy:** run [50237129115](https://github.com/shahrozrzm/OZRAN/actions/runs/50237129115):
  - gate passed; no pending migrations;
  - `CRON_SPLIT` still "on";
  - Cloudflare version `15c7fd15`;
  - smoke test passed on its first attempt (build `d91f9f3bf86d`).
- **Browser matrix:** run 50237129069 (Firefox, WebKit) passed.
- **Live check (06:13 UTC):**
  - the new texts are served on `/roadmap`, `/fa/roadmap`, `/faq` in all six locales, `/docs/getting-started`,
    `/docs/token-creator` and `/about`;
  - "Maintenance only" is gone;
  - the roadmap shows "Last reviewed December 18, 2026".
- **Rollback, if needed:** a revert commit of d91f9f3. Not needed so far.

## BUG-002 — error 1102 under sustained load (P1)

- **Description:** part of live requests fail with Cloudflare error 1102 ("Worker exceeded resource limits").
- **Root cause:** Workers Free plan allows 10 ms CPU per request. Dynamic pages and API routes need more on a cold
  isolate (Prisma client and query compiler, Next.js page modules). The limit is enforced in bursts after sustained
  load; requests at 10–26 ms are sometimes killed while far bigger ones pass. See [ROOT_CAUSE_ANALYSIS.md](ROOT_CAUSE_ANALYSIS.md).
- **Files:** `worker.ts`, `src/lib/server/db.ts`, `src/lib/server/db-adapter.ts`, `src/lib/server/edge-fast.ts`, OpenNext build.
- **Reproduce:** sustained mixed traffic for ~25 minutes (`mix2.sh`, `prodcheck.cjs` in the QA scratchpad); watch the
  Cloudflare tail for `exceededCpu`.
- **User impact:** intermittent error page or failed API call; retry usually works.
- **Security / financial impact:** none found. Writes are atomic and idempotent, so a killed request does not leave a
  half-written record (checked for token creation, trade recording, wallet sign-in).
- **Proposed fix:** owner decision. Either the Workers Paid plan (rejected by the owner for now), or more CPU work
  (steps 3+4 were deployed and rolled back today; a fair test needs a 50/50 gradual deployment).
- **Regression test:** `tests/unit/worker-warmup.test.ts` (warm-up safety); production protocol in BUG_TRACKER.
- **Evidence:** BUG_TRACKER "Steps 3 + 4 deployed and ROLLED BACK"; tail runs 50019553723, 50021611308, 50024745110.
- **Final report (2026-12-17):** [BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md).
  - Cause established with complete Workers Logs.
  - The every-minute background job was the main source until 8e0ca93 went live (2026-12-16 ~23:10 UTC); since then it
    has had 0 kills in 24 h.
  - The remaining sources are the 5-minute job (about 450 ms per run), fresh isolates and sustained single-client load.
  - The Paid plan would remove CPU kills at the current code and volume; the measured bill is $5 per month.
- **Owner decision (2026-12-18):** Free plan with guard rails for the small Devnet group; daily read-only check and switch threshold in [BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md) §6. Baseline run 50193031447: GUARD RAILS OK.
- **Options 2 and 7 (2026-12-18):** option 2 (own Cron Triggers for the monitor and curve upkeep, behind `CRON_SPLIT`) and option 7 (`/api/health` liveness without Next.js) were prepared on branch `claude/bug002-options-2-7` and checked with unit tests and in local workerd. Deploy 1 (switch off) went live at 04:23 UTC with the owner's approval; see [Production deployment 5](#production-deployment-5-2026-12-18-bug-002-options-2-and-7-split-off). Results:
  - 4 triggers are registered;
  - the new triggers fire and do nothing;
  - all three 5-minute jobs still log;
  - `/api/health` costs 0–2 ms CPU.

  Deploy 2 (switch on, approved separately) went live at 05:02 UTC; see [Production deployment 6](#production-deployment-6-2026-12-18-cron-split-on).
  - Each job now runs once per 5 minutes on its own trigger.
  - Per-invocation CPU fell by about a quarter to a third.
  - Total cron CPU roughly doubled.
  - The effect on kills is being watched by the daily check.

  Details in [BUG002_FINAL_REPORT.md](BUG002_FINAL_REPORT.md) §7.
- **Status:** OPEN, reduced, monitored.

## BUG-009 — no database backup has ever completed (P1)

- **Description:** the workflow "Database backup (daily, encrypted)" fails at its first step on every run.
- **Root cause:** the repository secret `BACKUP_PASSPHRASE` is not set (the job log shows the variable empty; the
  value of any secret was not and cannot be read). The workflow refuses to run without it, as designed.
- **Files:** `.github/workflows/db-backup.yml`, `scripts/db-backup.sh`.
- **Reproduce:** `gh run list -R shahrozrzm/OZRAN --workflow "Database backup (daily, encrypted)"` → 5 of 5 failed
  (2026-12-13 … 2026-12-17), each in ~9 s at "Check settings".
- **User impact:** none today; in a database incident there is no off-site copy to restore from, only whatever
  Neon itself keeps (its restore window on the current plan was not checked in this audit).
- **Security / financial impact:** potential loss of all account, token, fee-receipt and audit-log records.
- **Proposed fix:** owner sets `BACKUP_PASSPHRASE` (≥ 24 characters, kept offline) in GitHub → Settings → Secrets and
  variables → Actions, then runs the workflow once by hand. No code change needed.
- **Regression test:** the workflow itself (dump → restore into a scratch database → compare tables, row counts and
  latest migration → encrypt → decrypt check).
- **Evidence:** run 50009961487 log; **local restore drill passed** with the same script against the local database
  (64 tables, 13 343 rows identical after restore, same latest migration, encrypt + decrypt check OK, 2 s).
- **Owner action done (2026-12-17 ~22:05 UTC):** `BACKUP_PASSPHRASE` set. The value was never seen by this session.
- **Second cause, found by the first real run:** run [50169492038](https://github.com/shahrozrzm/OZRAN/actions/runs/50169492038)
  (from the default branch) got past "Check settings" and dumped 2.1 MB, then failed the restore test with
  "the restored database does not have the same tables". The diff showed one table, `public._prisma_migrations`, at a
  different line in each list:
  - `count_rows` sorted the list with `ORDER BY` on each server, on text values, so each server used its own collation;
  - Neon's collation and the scratch server's `C` collation order a leading `_` differently;
  - the line-by-line comparison then reported a difference that was not there.
  The local drill had not caught it because there both databases use the same collation.
- **Reproduced locally:** a source database with ICU `en-US` collation and a restore database with `C`. The old script
  fails with the same message; the fixed script passes.
  - A target missing one table is still reported.
  - A database error still stops the script (`pipefail`).
  - Scratch files: `scratchpad/bug009/`.
- **Fix:** fefa442 (`claude/stability-validation`), cherry-picked as 27d920d (`claude/stability-fixes`): both lists are
  sorted with `LC_ALL=C sort` instead of `ORDER BY`. One line in `scripts/db-backup.sh`, no app code.
- **First successful backup:** run [50170182813](https://github.com/shahrozrzm/OZRAN/actions/runs/50170182813), from
  `claude/stability-fixes` (27d920d):
  - read-only dump 2.1 MB;
  - restore test: 64 tables, 711 rows in both the backup and the source, same latest migration
    (`20261216170637_audit_log_created_at_index`);
  - encrypted file 2.0 MB, decrypt check OK;
  - artifact `ozran-db-backup-50170182813` kept 30 days.
- **Restore drill:** run [50170345638](https://github.com/shahrozrzm/OZRAN/actions/runs/50170345638), which never contacts production:
  - artifact downloaded and its SHA-256 checked;
  - a wrong passphrase was refused;
  - decrypted (2.1 MB) and restored in 1 s: 64 tables, 711 rows;
  - the latest migration matches the code; the newest user row is from 2026-12-17 09:23.
- **Deployed:** 27d920d went to the default branch at 22:16 UTC with owner approval (deployment 4). A backup run from the
  default branch passed (run 50171109335).
- **Status:** fixed. Not yet observed: the first **scheduled** run (02:17 UTC). A failure there would open a
  "Database backup failed" issue.
- **Check at 2026-12-18 02:45 UTC:** the scheduled run had **not started yet**. This is not a failure. GitHub starts
  this repository's scheduled runs late: the last five scheduled backup runs (12-13 → 12-17) started between 08:25
  and 21:39 UTC for a 02:17 schedule (see BUG-020). Status unchanged; the run will be checked again later the same day.
- **First scheduled run observed (checked 2026-12-18 12:38 UTC):** run [50254711856](https://github.com/shahrozrzm/OZRAN/actions/runs/50254711856), event `schedule`, branch
  `claude/ozran-build`, started 08:12:56 UTC (about 6 h after the 02:17 schedule, BUG-020), all steps green in 28 s:
  - read-only dump 2.1 MB;
  - restore test in a scratch database: 64 tables, 721 rows in the backup and 721 in the source, same latest migration
    (`20261216170637_audit_log_created_at_index`);
  - encrypted file 2.0 MB, decrypt check OK;
  - artifact `ozran-db-backup-50254711856` (2 043 625 bytes) kept until 2027-01-17;
  - "Report a failed scheduled backup as an issue" skipped, as it should be on success. That alert step has still
    never fired for real.
  Read from the job log; no secret was read or printed. This run's artifact was not downloaded or restored by a drill
  (the drill ran on 12-17 against run 50170182813).
- **Status:** fixed and observed: the scheduled nightly backup works. Still open around it: BUG-020 (late scheduled
  runs) and an off-GitHub copy of the backups (artifacts live 30 days on GitHub only).

## BUG-005 — token not recorded when the tab closes after signing (P2)

- **Description:** if the creator closes the tab after the wallet signs but before the page reports "created", the
  token and the platform fee are on chain but the creation stays PREPARED: no My Tokens entry, no fee receipt.
- **Root cause:** `src/components/tokens/create-wizard.tsx` generates the mint keypair after `prepare`, signs, waits
  for confirmation, and only then sends `{signature, mint}` to `/api/tokens/creations/[id]/submit`. Nothing is
  persisted between signing and submitting, and the server does not know the mint before submit, so it cannot find
  the transaction itself.
- **Files:** `src/components/tokens/create-wizard.tsx`, `src/app/api/tokens/creations/*`, `src/lib/server/token-creations.ts`.
- **Reproduce:** Devnet Token Creator → sign → close the tab at once. Seen in QA (tokens QAB1, QAB2).
- **User impact:** paid creation missing from the account; Transaction Center also showed two entries for one creation.
- **Security / financial impact:** fee received but no receipt in the revenue ledger (under-reported revenue, user
  has no receipt). No loss of funds.
- **Fix (approved by the owner, commit c9292b3):**
  1. Client (`create-wizard.tsx`): the mint keypair is made before `prepare` and its address is sent with it. Right
     after the wallet sends the transaction, `{creationId, mint, signature, network, symbol}` is kept in local storage
     (`src/lib/client/pending-creations.ts`) until the server gives a final status. The next visit to the Token
     Creator re-submits it through the existing submit route. No key is stored. A storage that refuses writes does not
     break the flow.
  2. `prepare` accepts an optional `mint` (older open pages send none) and stores it. `submit` accepts only that mint
     for a creation prepared with one.
  3. Server: `reconcileCreations()` runs with the monitor job (every 5 minutes; at most 5 creations per run; one query
     when there is nothing to do). SUBMITTED creations are re-checked with `finalizeCreation`. PREPARED creations with
     a mint, 2 to 30 minutes old, get the mint's creation transaction from `getSignaturesForAddress` (oldest
     successful signature; no guess if the history is longer than 3 000 entries), are claimed exactly as the submit
     route claims them, and are verified by the same `finalizeCreation`. Per-creation errors are logged and counted;
     a failure of the whole job is logged and reported as `null`, never thrown.
  - No schema change: `TokenCreation.mint` was already nullable. Nothing is recorded without the existing on-chain
    verification.
- **Regression tests:** `tests/integration/token-reconcile.db.test.ts`, `tests/integration/token-prepare-mint.db.test.ts`,
  `tests/integration/token-submit-race.db.test.ts` (+1), `tests/unit/pending-creations.test.ts`. The server-side tests
  fail on the old code. The signature lookup was also run read-only on Devnet for QAB1 and QAB2: it returns their
  recorded creation signatures.
- **Limits:** creations already left PREPARED before this change have no stored mint and are not recovered (QAB1 and
  QAB2 were recorded by hand during QA). Creations older than 30 minutes are not looked at. Not yet run against a
  real wallet-signed Devnet creation with the page closed (no transaction was sent in this audit).
- **Deployed:** d95e9cb (2026-12-17).
- **Devnet test (2026-12-17):** the production code was run locally against the real Devnet in three scenarios: closed before broadcast, closed after broadcast, and user returns. All three were correct; see [STABILITY_VALIDATION_REPORT.md](STABILITY_VALIDATION_REPORT.md) §2.
- **Production test (2026-12-17, owner-approved):** run on the live site and its production database. Devnet only.
  - **Setup:** the real create wizard driven by Playwright, with the QA wallet (a Devnet test keypair standing in for Phantom). The page was closed right **after** broadcast, before it saw the signature (scenario A2).
  - **Transaction:** 22:34:02 UTC, Devnet tx `4V8c9o1riq1hVyeYBvhChdynAqTYRBB9ofV7SaVKwBsvfFdnaXgQq6SMzsg4TwGxnsX432SCrHok2P6uFr4MwKS8`, finalized, no error:
    - mint `96n9AZjt7hYXsTpi9uUnmFwfzg1SCp1cCNmJowp2Xu2h` (`QA5P`), supply 1,000,000, exactly one signature on the mint;
    - fee 0.05 SOL to the Devnet treasury.
  - **While the page was closed:** the creation stayed PREPARED (polled every 30 s).
  - **Recovery:** between 22:40:42 and 22:41:12, after the 22:40 run of the production Worker's 5-minute cron, the token appeared in My Tokens with nothing else sending submit.
  - **What was recorded, read from the live APIs with the QA session:**
    - exactly 1 fee receipt (50,000,000 lamports, Devnet, same signature);
    - exactly 1 transaction record (`token_create`, confirmed);
    - 1 token row;
    - the My Tokens page lists `QA5P`, and its token page returns 200.
  - **No double processing:** the same checks again after the 22:45 run gave unchanged counts.
  - **Workers Logs:** in that hour, 11 of 12 runs of the 5-minute job succeeded and 1 was killed (exceededCpu, BUG-002). Per-run counts are not in the grouped logs.
  - **Records left in production:** a QA user (wallet `DhL5u1…pNsg`), the `QA5P` token, its Devnet fee receipt and its transaction record. They are normal records; none was deleted.
- **Still not verified:** a real Phantom extension; scenario B (user returns) on production. B was verified locally only.
- **Status:** FIXED and **verified on the production Worker** (scenario A2, Devnet).

## BUG-008 — shared in-flight promise across requests (P2)

- **Description:** `cached()` de-duplicated concurrent calls with one process-wide map of promises.
- **Root cause:** on Workers, a request that awaits a promise created by another request fails when that request is
  cancelled or killed ("This promise was created by a request that has since ended"), giving HTTP 500.
- **Files:** `src/lib/market/cache.ts`.
- **Reproduce:** tail 49972892312 (`/api/launchpad/curves/<address>`); unit test reproduces the mechanism.
- **User impact:** extra 500s whenever one request is killed by 1102 or a client disconnects.
- **Security / financial impact:** none (read-only data).
- **Fix:** on Workers the in-flight map is per request (keyed by the request's `ExecutionContext`, like the database
  adapter); finished values are still shared (TTL store and edge cache). Outside a request nothing is shared in flight.
  Node keeps the process-wide map.
- **Regression test:** `tests/unit/cache.test.ts` "in-flight calls are per request on Workers" (4 tests).
- **Evidence:** the same scenario with process-wide sharing fails ("promise rejected … request A was killed").
- **Status:** FIXED, deployed (d95e9cb). **Not verified.**
- **Controlled test (2026-12-17):**
  - locally, the old code shares one in-flight load across requests and the new code does not;
  - the local runtime does not cancel a request when its client disconnects, so the failure itself was not reproduced;
  - in production, 3 first requests were really cancelled in flight, and no BUG-008 failure followed. Whether those requests shared an isolate is unknown.
  - See [STABILITY_VALIDATION_REPORT.md](STABILITY_VALIDATION_REPORT.md) §3, and BUG-019 for a side effect.

## BUG-010 — RESTRICTED accounts could change launchpad projects (P3)

- **Description:** `POST /api/projects` refuses RESTRICTED accounts, but `PATCH /api/projects/[id]`, `/submit`,
  `PUT /launch` and `POST /sale` did not.
- **Root cause:** those routes authorize with `loadProject({ forEdit })`, which checked ownership and SUSPENDED
  projects only; `requireActiveUser` was never called.
- **Files:** `src/lib/server/projects.ts`, `src/app/api/projects/[id]/route.ts`.
- **Reproduce:** restrict an account that owns a project; PATCH it → was 400/200, not 403.
- **User impact:** an admin's restriction did not stop the user from publishing launchpad content for review or
  attaching a sale.
- **Security / financial impact:** authorization gap; moderators still review before anything is public, and on-chain
  sale contributions do not depend on this check.
- **Fix:** `loadProject` refuses RESTRICTED accounts for edits (same 403 and message as `requireActiveUser`), using the
  session it already loaded (no extra query). Deleting one's own draft stays allowed.
- **Regression test:** `tests/integration/project-restricted.db.test.ts` (3 tests, real database).
- **Evidence:** fails on old code: `expected 400 to be 403`.
- **Status:** FIXED (7a6bc01), deployed (d95e9cb).

## BUG-011 — reconciliation reported RPC errors as missing receipts (P3)

- **Description:** `GET /api/admin/reconcile` turned any `getTransaction` error into "no transaction".
- **Root cause:** `.catch(() => null)` on the RPC call, and `null` means "missing" in `reconcileReceipt`.
- **Files:** `src/app/api/admin/reconcile/route.ts`, `src/lib/finance/reconcile.ts`.
- **Reproduce:** rate-limited or unavailable RPC during a reconciliation run.
- **User impact (admins):** false "missing on chain" results and a false `finance.reconcile.discrepancy` warning in
  the security audit log.
- **Security / financial impact:** misleading financial-control signal (alarm fatigue, or a wrong investigation).
- **Fix:** RPC failure → status `unverified` with the error. `summary.ok` stays false (not everything was checked); new
  `summary.discrepancy` is true only for receipts the chain contradicts, and only that writes the audit entry.
- **Regression test:** `tests/unit/reconcile.test.ts` (+3), `tests/unit/reconcile-route.test.ts` (2).
- **Evidence:** fails on old code: `expected ['match','missing'] to deeply equal ['match','unverified']`.
- **Status:** FIXED (6e23180), deployed (d95e9cb).

## BUG-014 — launch edit could stay public without review (P3)

- **Description:** `PUT /api/projects/[id]/launch` on an APPROVED project saved the parameters first and then moved
  the project back to review with `.catch(() => null)`.
- **Root cause:** the catch was meant for a concurrent-edit conflict but swallowed every error.
- **Files:** `src/app/api/projects/[id]/launch/route.ts`.
- **Reproduce:** database error during the status move → reply 200, project still APPROVED with new parameters.
- **User impact:** investors could see sale parameters no moderator reviewed (rare: needs a failure at that moment).
- **Security / financial impact:** moderation bypass in an edge case.
- **Fix:** move to review first, not caught (409 on conflict, 500 otherwise), then save. A failure after the move only
  leaves the listing in review. Same pattern as `PATCH /api/projects/[id]`.
- **Regression test:** `tests/integration/project-launch-review.db.test.ts` (2 tests, real database).
- **Evidence:** fails on old code: `expected 200 to be 500`.
- **Status:** FIXED (71efe46), deployed (d95e9cb).

## BUG-007 — missing translation keys (P3)

- **Description:** curve wizard showed the raw key `curves.create.fees`; the roadmap textarea in the project form had
  the raw key `common.description` as its accessible name (screen readers read it out).
- **Root cause:** keys never added to `en.json`; `scripts/check-i18n.ts` compares locales with English only.
- **Files:** `src/messages/{en,zh,es,ar,fa,ru}.json`; `curve-create.tsx:538`, `project-form.tsx:154`.
- **Fix:** keys added in all 6 locales, using the terms already used elsewhere in each locale.
- **Regression test:** `tests/unit/i18n-usage.test.ts` scans 538 source files: 3 250 literal `t()` calls and 235 template keys.
- **Evidence:** fails on old messages, listing exactly the two keys.
- **Status:** FIXED (1f3646c), deployed (d95e9cb).

## BUG-013 — web push kept a failed key import (P4)

- **Root cause / fix:** `pushToUser` cached the `importVapidKey` promise; a rejection stayed cached until the key
  changed. A failed import is now dropped. File `src/lib/server/web-push.ts`.
- **Impact:** push notifications silently stop for that instance (in-app notifications unaffected).
- **Regression test:** `tests/unit/web-push-key-retry.test.ts` (fails on old code: 1 import instead of 2).
- **Status:** FIXED (730b466), deployed (d95e9cb).

## BUG-015 — one fee counted for two creations (P4)

- **Description:** `verifyTokenCreation` checks the treasury's balance increase in the transaction. A hand-built
  transaction that creates two prepared mints and pays one fee passes for both. The first creation records the
  receipt; the second fails the `FeeReceipt (signature, network, feeKey)` unique constraint inside the confirm
  transaction, so it stays SUBMITTED and every status poll answers 500.
- **Files:** `src/lib/solana/verify-token.ts`, `src/lib/server/token-creations.ts`.
- **Reproduce:** not possible from the UI (it builds one mint per transaction); needs a custom transaction.
- **Impact:** no gain for the user (the second token gets no platform record); log noise and a stuck row.
- **Fix (commit 6b053a3):** before confirming, `finalizeCreation` looks for a token-creation receipt of the same
  signature and network. If it belongs to another creation, this creation is marked FAILED ("The platform fee in this
  transaction was already counted for another token creation"). The first creation and its records are untouched.
- **Regression test:** `tests/integration/token-finalize-guards.db.test.ts` (fails on the old code with
  `Unique constraint failed on the constraint: FeeReceipt_signature_network_feeKey_key`).
- **Status:** FIXED (6b053a3), deployed (d95e9cb).

## BUG-017 — a failed check could overwrite another user's transaction record (P3)

- **Found:** while working on BUG-005, by reading `finalizeCreation`.
- **Description:** the submit route accepts any signature from the client. When the on-chain check failed,
  `finalizeCreation` upserted the `Transaction` row of that signature with `status: FAILED` without checking whose row
  it was. User B could submit user A's confirmed creation signature for one of B's own creations: the check fails
  (wrong wallet), and A's record in the Transaction Center turned FAILED. B could also create a FAILED record for A's
  signature before A's own was written.
- **Files:** `src/lib/server/token-creations.ts`, `src/lib/solana/verify-token.ts`.
- **Impact:** a user's transaction history could be falsified by another signed-in user. Tokens, fee receipts and funds
  were not affected (they are written only on the confirmed path, which requires the creator's own wallet).
- **Fix (commit 6b053a3):**
  - `verifyTokenCreation` flags a transaction not paid and signed by the creator wallet as `foreign`. This check now
    runs before the on-chain result, so another user's failed transaction is also foreign.
  - A foreign transaction gets no record.
  - Otherwise a missing record is created, and an existing record is changed only if it belongs to this user and is
    not CONFIRMED.
- **Regression tests:** `tests/integration/token-finalize-guards.db.test.ts` (3 BUG-017 tests plus one showing that the
  user's own failed transaction is still recorded), `tests/unit/verify-token.test.ts` (+1). Fail on the old code.
- **Not checked:** whether this was ever used in production (the production database was not queried in this audit).
- **Status:** FIXED (6b053a3), deployed (d95e9cb).

## BUG-016 — errors silently ignored (P4)

- `cron/curves`: a curve sync that threw counted as 0, no log → now logged and listed in the report (`syncErrors`).
- `projects/[id]/sale` GET: failed mirror update of launch status ignored → now logged.
- `curve-migrator`: failure to raise the "manual intervention" alert ignored → now logged.
- `admin/emergency`: failure to raise the alert after a switch change ignored → now logged.
- **Regression test:** `tests/unit/cron-curves-errors.test.ts` (fails on old code: no `syncErrors`).
- **Status:** FIXED (2133b11), deployed (d95e9cb).

## BUG-018 — token creation listed twice in the Transaction Center (P4)

- **Description:** a token creation also writes a `Transaction` row (kind `token_create`) with the same signature. The
  Transaction Center merges both sources and de-duplicated only swaps, so each recorded creation appeared twice. Seen
  in QA together with BUG-005.
- **Files:** `src/lib/server/tx-center.ts` (used by `/api/me/transactions` and the developer API `/api/v1/me/transactions`).
- **Fix (commit d4ee1c3):** the creation entry is kept (token and platform fee) and takes the network fee from the
  record; the record is not listed again. Display only; no record is changed. Developer-API callers no longer get the
  duplicate `token_create` entry.
- **Regression test:** `tests/integration/tx-center-creator.db.test.ts` (+1; old code: "expected [ … ] to have a
  length of 1 but got 2").
- **Status:** FIXED (d4ee1c3), deployed (d95e9cb).

## BUG-019 — identical upstream requests not de-duplicated after the BUG-008 fix (P4)

- **Description:** since the BUG-008 fix, each Workers request de-duplicates only its own calls. Two requests for the
  same uncached key, a few milliseconds apart, therefore each call the provider. Before the fix, requests on the same
  isolate shared one call.
- **Evidence:** production trials on `/api/market/search` (2026-12-17, run 50076108107). A second identical search
  30–90 ms after the first returned 502 "jupiter is unavailable (rate limited)" in 4 of 12 control trials, while the
  first returned 200 in 12 of 12. See [STABILITY_VALIDATION_REPORT.md](STABILITY_VALIDATION_REPORT.md) §3.
- **User impact:** a search, or a cold market list, can show "provider unavailable" during a burst. Stale values and the
  shared edge cache cover most market lists, so it shows mostly on search with a new query.
- **Security / financial impact:** none (public read-only data).
- **Fix (61954ff, then ca881a1):** on Workers, a request that finds another request already loading the same key waits
  for that value to arrive in the shared in-memory store, checking with its own timers. It never awaits the other
  request's promise, so BUG-008 cannot come back. The loading request marks itself alive every 100 ms with its own timer;
  a cancelled or killed request's timers stop, so the waiting request gives up after 400 ms without a sign of life and
  loads the key itself. It also loads it itself when the other call fails, or after 12 s. Node is unchanged.
- **First version rejected by its own check:** 61954ff waited at most 3 s from the other call's start. A local workerd run
  with a slow database showed the second request waiting out the 3 s and then loading the key anyway (8 queries instead
  of 4, and 1.5 s slower). ca881a1 replaced the fixed limit with the sign-of-life rule above.
- **Regression tests:** `tests/unit/cache.test.ts`, 6 BUG-019 tests; 4 fail on the d95e9cb code.
- **Local workerd check** (production code d95e9cb + the fix, `/api/platform/stats`, database replies delayed 1.2 s,
  second request 1.5 s after the first; database queries counted at a proxy):

  | Build | Second request ends at | Database queries for the pair |
  |---|---|---|
  | d95e9cb (live) | 6.37 s, its own load | not counted (own load) |
  | + 61954ff (first version) | 7.88 s | 8 (two loads) |
  | + ca881a1 (final) | 4.88 s, with the first | **4 (one load)**, in 3 of 3 runs |

- **Not verified:** in production (needs a deploy, owner approval). The cancelled-request path is covered by unit tests
  only: the local runtime does not cancel a request when its client disconnects.
- **Production trials after the deploy** (`/api/market/search`, new query per pair, second request 30–90 ms after the
  first; outcomes read back from Workers Logs, run 50094755928):

  | | Pairs | Second request 502 (rate limited) | First request 502 |
  |---|---|---|---|
  | Before (d95e9cb, run 50076108107) | 12 | 4 | 0 |
  | After (660074f) | 24 | 3 | 2 |

  - The second request's wall time (35–60 ms) matched its own upstream call in about 20 of 24 pairs. In those pairs the two
    requests ran in **different isolates**, where in-isolate waiting cannot help. The 4 pairs with a 3–8 ms second
    request got the first request's value.
  - The difference (4/12 vs 3/24) is within chance. **Not verified as fixed.**
  - Cancelled-first-request trials (12 pairs, the first request aborted by the client): the second request returned 200
    in 12 of 12; no 500. One first request was cancelled inside the Worker. BUG-008 did not come back in this check.
- **Follow-up fix (9d9bb9f, on `claude/stability-fixes` as ba7b6e9, not deployed):** `fetchJson` retries a rate-limited
  (429) **GET** once, after Retry-After (up to 2 s) or 500–900 ms. It works across isolates. A POST is never repeated
  (it may send a transaction or create an order). Regression tests: `tests/unit/market-http-retry.test.ts` (5; 3 fail
  without the fix). Branch checks:
  - types and lint clean;
  - translations: 0 problems;
  - tests: 684 passed, 1 skipped.
- **Deployed** 2026-12-17 16:33 UTC (deployment 3, build `ba7b6e94f85c`, Cloudflare version `c94adeec`).
- **Production trials after the retry deploy:** two runs of 24 pairs (16:35 and 16:38 UTC). Same method and route as above, no client abort. Outcomes and wall times come from Workers Logs (run 50103244102) and the client.

  | Build | Pairs | Second request 502 | First request 502 | All requests 502 |
  |---|---|---|---|---|
  | d95e9cb (no fix) | 12 | 4 | 0 | 4 / 24 |
  | 660074f (in-isolate wait) | 24 | 3 | 2 | 5 / 48 |
  | ba7b6e9 (+ 429 retry) | 48 | **0** | 3 | **3 / 96** |

  - **Retries seen:** a normal request takes 35–60 ms in the Worker, and a retry adds at least 500 ms. Four requests took
    579–851 ms. Three of them (R3A-3, R3A-21, R4A-10) still ended in 502 "rate limited" after the retry, so the second
    attempt also got 429. One (R3A-8, 626 ms) ended in 200; it was most likely rescued by the retry. That is inferred from its wall time:
    the code writes no log line for a retry.
  - **No second request was retried.** All 48 took under 500 ms. So their 0 failures is not the retry's doing.
    The rate limit simply hit other requests this time.
  - **Statistics:**
    - 3/96 vs 9/72 for the two earlier builds together (Fisher exact, two-sided): p = 0.03.
    - 3/96 vs 5/48 for 660074f alone: p = 0.12.
    - The runs were at different times, and Jupiter's limit is not under our control.
- **Status: reduced, not fixed.**
  - The error rate fell, but a single retry after 0.5–0.9 s does not get past Jupiter's limit in 3 of 4 cases.
  - The remaining failures are the provider's rate limit, shown to users as a clear "rate limited" message, not a crash.
  - A longer wait or more retries would hold the request (and the Free-plan worker) longer, so it is not done without a decision.
- **Real traffic since the retry deploy** (read 2026-12-19, read-only: `production-analytics.yml` mode `market`, runs
  50436935364 and 50437159869; 168 h of Workers Logs, 12-12 04:53 → 12-19 02:45 UTC; 9,839 API requests; the 203 QA
  trial requests are excluded):

  | Window | Market requests | Market 502 | Of them, search | 502 on any API route |
  |---|---|---|---|---|
  | 131 h before the retry deploy (to 12-17 16:33) | 617 | 44 | 3 (0 × 502) | 89 |
  | 34 h after it (to 12-19 02:45) | 146 | **0** | 2 (0 × 502) | **0** |

  - The last 502 on any API route was at 12-17 12:02 UTC (`/api/market/tokens`), before the retry deploy.
  - Most earlier 502s came in two bursts: 12-12 08–09 h (mostly `/api/market/chart`, called by tools) and 12-16
    21–22 h (mostly `/api/platform/network`, 2–4.5 s walls, during the BUG-002 period).
  - **This does not prove a fix.** Real token searches are rare (5 in 7 days). The trials above showed that Jupiter's
    free-tier limit can still answer 429 after the retry. The remaining cause is external.
- **Display defect found and reproduced (2026-12-19).** When a search did fail, the user was told something false:
  - the search palette (`src/components/shell/search-palette.tsx`) caught the error and showed "No results", as if the
    token did not exist. Reproduced locally on `/fa/app` with a 502 `UPSTREAM_ERROR` answer;
  - market error cards showed the server's English text "jupiter is unavailable (rate limited)" in all six locales:
    `ApiErrorLocalizer` had no translation for `UPSTREAM_ERROR`.
- **Fix (a80b23b, branch `claude/bug019-market-ratelimit`, from production 4b7be67; not merged, not deployed):**
  - search palette: shows the error (`role="alert"`) in place of "No results". It clears on the next working search, on
    a query too short to search, and when the palette closes. Aborted requests are still ignored;
  - `ApiErrorLocalizer`: translates `UPSTREAM_ERROR` from `details.provider`: "{provider} is busy right now (too many
    requests)…" for a rate limit, "{provider} is not answering right now…" otherwise. An unknown provider keeps the
    server text;
  - `errors.api.upstream` and `errors.api.upstreamBusy` added in all six locales;
  - display only: no change to retries, caching, rate limits, server code or how long a request holds the worker.
- **Regression tests:** `tests/e2e/search-errors.spec.ts`, 4 tests: busy message in en and fa; the message clears after a
  working search; translated market list error card (fa). **All 4 fail on the old components** (no error element; the
  card shows "jupiter is unavailable (rate limited)") and pass with the fix, 20 of 20 over 5 repeats.
- **Branch checks:**
  - types and lint clean; translations 4,393 keys, 0 problems;
  - unit tests 764 passed, 1 skipped;
  - nearby browser specs (`errors`, `a11y`, `app`, Chromium): 64 passed;
  - screenshots, Persian, desktop and phone: the message fits and reads right to left;
  - Firefox/WebKit matrix on the branch (no secrets, no deploy),
    [50438981548](https://github.com/shahrozrzm/OZRAN/actions/runs/50438981548): Firefox **261 passed, 6 skipped,
    0 flaky**; WebKit **285 passed, 3 skipped, 0 flaky**. Each is 4 more than the TEST-1 branch run (257, 281): the new
    tests ran in both browsers.
- **Follow-up: trade token picker** (`src/components/trade/token-select.tsx`; swap, limit and DCA; only reachable on
  Mainnet, which is off in production). **Fixed on branch `claude/token-picker-errors` (691f9a8, from production
  `03a8fbf`), not merged, not deployed** (owner asked for it on a branch, 2026-12-19).
  - **Reproduced** on the local server (Mainnet is on locally; the network is picked in the browser, as the DCA test
    does), with a faked 502 "rate limited" answer:
    - a pasted mint showed "No market data for this mint. It may be new or illiquid." and "No tokens found";
    - a failed default list showed 6 loading bars that never ended, with no error and no retry.
  - **Fix:** the search error is shown (`role="alert"`, translated by `ApiErrorLocalizer`) in place of those lines; a
    failed default list shows the error card with a retry (loading bars while it retries); an answer for an older
    query can no longer overwrite a newer one. Display only, no server change.
  - **Tests:** 3 new picker tests in `tests/e2e/search-errors.spec.ts` (busy mint in en; message clears after a working
    search in fa; failed default list with retry). With only the test ids added to the old component, **all 3 fail**;
    with the fix all pass (spec 21 of 21 over 3 repeats).
  - **Test fix in the same commit:** the palette test from the release looked for "Bonk" on the whole page; the live
    price ticker on `/app` listed Bonk too, so it failed (strict mode, 2 matches). It now looks inside the palette only.
    The released suite has the same fragile check; it only fails while the live ticker lists Bonk.
  - **Branch checks:** types and `eslint .` clean; translations 0 problems; unit tests 770 passed, 1 skipped; Chromium
    291 passed, 0 failed (no retries); Firefox/WebKit matrix
    [50463813405](https://github.com/shahrozrzm/OZRAN/actions/runs/50463813405): Firefox **264 passed, 6 skipped,
    0 flaky**; WebKit **288 passed, 3 skipped, 0 flaky**.
  - Merging deploys and restarts the 7-day count; it waits for the owner's approval.
- **Status:** cause external (Jupiter's free-tier rate limit); rate reduced; display defect **fixed and deployed**.
- **Deployed** 2026-12-19 04:41:47 UTC in the owner-approved release `03a8fbf` (`claude/release-rc1`; the fix is commit
  `03a8fbf`, same files as a80b23b), Cloudflare version `1aeb90cd`. Checks on the live site:
  - `/api/health`: build `03a8fbf942a1`, `mainnetEnabled: false`;
  - `tests/e2e/search-errors.spec.ts` against the live site (`E2E_BASE_URL`; the provider answers are faked in the
    browser, no sign-in, no data written): **4 passed**, no retries.
  - Not checked live: a real Jupiter 429 reaching a real user. It cannot be caused on purpose without load on
    production, which is not allowed.

## BUG-020 — scheduled GitHub workflows run hours late or not at all (P3)

- **Description:** workflows on a `schedule` start much later than their cron time, and most runs never start.
- **Evidence** (GitHub Actions API, every scheduled run since each workflow was created; read 2026-12-18 22:05 UTC):

  | Workflow | Cron | Expected runs | Scheduled runs that happened | Delay / gap |
  |---|---|---|---|---|
  | Uptime monitor | `7,22,37,52 * * * *` | about 806 since 12-10 12:46 | **19 (2.4 %)** | gap between runs 3.1–21.6 h, median 8.2 h |
  | Database backup | `17 2 * * *` | 6 since 12-12 21:42 | 6 (one a day) | started **5.9–19.4 h late**; gap between backups 15.8–28.3 h |
  | Security scans | `17 4 * * 1` | 1 | 1 | started 16.5 h late |

- **Cause: GitHub's scheduler, confirmed; not this repository.**
  - **Where the delay is:** every scheduled run started the second GitHub created it (`run_started_at` equals
    `created_at`, 26 of 26). The delay is in GitHub creating the `schedule` event. It is not a queue, a runner or a
    concurrency group: the jobs take 8–136 s, so they never block each other.
  - **Ruled out on this repository's side:**
    - the cron syntax is valid and registered (runs do arrive as `schedule` events);
    - the workflows are `active` and on the default branch (`claude/ozran-build`);
    - the actor is the owner's account, which is active;
    - the repository is active, so the 60-day pause does not apply;
    - no schedule uses minute 0, GitHub's busiest time.
  - **GitHub documents this behaviour** (`github/docs`, `data/reusables/actions/schedule-delay.md`, fetched 2026-12-18):
    "The `schedule` event can be delayed during periods of high loads … If the load is sufficiently high enough, some
    queued jobs may be dropped. To decrease the chance of delay, schedule your workflow to run at a different time of
    the hour."
    - That advice is already followed.
    - GitHub gives no guarantee or service level for scheduled events.
  - **Observation, not proven:** the last two backups, and 5 of the 19 uptime runs, started within 45 minutes after a
    push to the default branch. Other runs came days after the last push, so pushes are not the trigger. GitHub does
    not document this.
- **User impact: none on site functions.**
  - Everything users depend on runs on Cloudflare Cron Triggers (`worker.ts`, `src/lib/server/cron-plan.ts`): price
    alerts, the monitor, data retention, token-creation recovery (BUG-005), curve upkeep, copy automation and webhooks.
  - In the 24 h read for BUG-002 §8 they fired on time:
    - every-minute: 1,440 of 1,440;
    - `*/5`: 288 of 288;
    - the two 5-minute slots: every 5 minutes since they were added.
  - The app reads nothing that a GitHub scheduled job produces.
- **Operations impact (owner, not users):**
  - **Outage detection from outside:** designed every 15 min, in practice every 3–22 h.
    - The Worker's own monitor still runs every 5 minutes on Cloudflare. It covers the database, RPC, error spikes, the
      treasury, the programs and the audit chain.
    - It raises alerts in the admin panel; Telegram and email only if those are set up (not checked).
    - It cannot report when the Worker itself is down.
  - **Backup recovery point:** up to 28.3 h old instead of 24 h, so about 4 h more at worst. The backup still ran every
    day (6 of 6).
- **Security / financial impact:** none.
- **Fix (smallest safe):**
  - **No change to workflows or production.**
    - The delay cannot be removed from this repository.
    - Extra cron slots or a catch-up trigger would still depend on the same scheduler.
    - Either would need a push to `claude/ozran-build`, which starts a production deploy.
  - **Regression guard** (branch `claude/bug020-schedule-guard`, commit 33361ef; merged as `6c255d2` in the owner-approved
    release of 2026-12-19, `03a8fbf`): `tests/unit/scheduled-workflows.test.ts`, 6 tests. It fails when:
    - a new scheduled workflow appears (only the three operations jobs are allowed);
    - any workflow calls `/api/cron/` (user-facing jobs stay on Cloudflare, and every cron job keeps its route);
    - a schedule starts at minute 0;
    - a scheduled workflow loses its manual trigger, so a dropped run could no longer be replaced by hand;
    - the backup or the uptime check could overlap, or cancel a run in progress.
  - **Tests:**
    - 6 of 6 pass.
    - Each rule was broken on purpose: cron moved to `*/15`, manual trigger removed, a new scheduled workflow calling
      `/api/cron/curves`, `cancel-in-progress: true`. 4 of 6 tests failed, then 1 of 6, as intended.
    - Full unit suite: 578 passed, 1 skipped. eslint and `tsc` clean.
  - **Owner options (no purchase):**
    - an external uptime monitor on a free plan, independent of GitHub (a new account, so the owner's choice);
    - when a backup is more than 26 h old, start it by hand (Actions → "Database backup" → Run workflow). The daily
      guard-rail check in the Claude session already reads the backup's age.
- **Status:**
  - Cause confirmed: GitHub-side, documented by GitHub.
  - No user-facing impact.
  - Guard test ready on a branch, to merge with the next approved release. A merge on its own would start a production
    deploy and restart the 7-day count.

## BUG-006 — evidence script below the safety screen (P4)
- **Cause:** `scripts/vault-executor-devnet-live.ts` seeded a 0.3 SOL pool and bought 4 s after the pool opened. The
  Devnet pre-buy screen needs 0.5 SOL and a pool at least 10 minutes old, so the buy was correctly skipped.
- **Fix (51d2684):** the script seeds 0.6 SOL, checks the pool against `SCREEN_DEFAULTS` and waits until the pool is old
  enough. The screens are unchanged.
- **Evidence:** run [50083086010](https://github.com/shahrozrzm/OZRAN/actions/runs/50083086010), "EXECUTOR RUN OK", no
  FAIL line. The run waited 625 s, then covered: copy of the buy, replay refused, copy of the sell, position closed, pause
  stops the automation, the revoked executor is refused, and withdrawal. All 12 transactions of the run were read back
  from Devnet: finalized, no error. Throwaway CI database; executor and leader keys made in the run and discarded.
- **Status:** FIXED, verified on Devnet.

## BUG-021 — a failed wallet balance read was never retried (P4)

- **Description:** `useTokenBalance` read a wallet balance once. If that read failed (the RPC proxy answers 502 when
  Devnet does not answer), the balance stayed empty until the page was reloaded or the wallet changed.
- **User impact:** on a curve the sell presets (25/50/75/100%) and the balance line stayed off or showed "—"; the same
  hook feeds the swap, pool, lock and curve-create panels. No wrong amount was ever shown.
- **Security / financial impact:** none. Amounts are still checked by the wallet's simulation and by the program.
- **Fix (`8e0c1b5`, branch `claude/stable-beta-fixes`, not deployed):** a failed read is tried again after 1, 2 and 4 s
  (`src/lib/client/read-retry.ts`), at most 3 extra reads per failure. A 429 is not retried again, because the Solana
  RPC client already retried it. The last balance read for the same wallet and mint stays; only the newest read may set
  the balance; a balance never shows for another wallet or mint; retries stop on unmount.
- **Regression tests:** `tests/unit/read-retry.test.ts` (6); `tests/e2e/curves.spec.ts` "a failed wallet balance read is
  tried again, without a reload (BUG-021)": every balance read in the first 2 s answers 502. **Old hook: failed 12 of 12
  runs; new hook: passed 12 of 12.** The test curve has migrated, so it checks the balance line, not the presets (off by
  design on a closed curve).
- **Status:** FIXED and deployed: live in `4702bd0` on 2026-12-18 (owner-approved); the e2e test passed against production.

## Observations (not defects, no change made)

| ID | Observation |
|---|---|
| OBS-1 | Moderators (`admin.audit.view`) can acknowledge/resolve ops alerts and mark errors resolved. Audit-logged; a separate permission would be a design change, not made. |
| OBS-2 | npm audit: 7 moderate (prod). All come from `stream-json` via `jayson` via `@solana/web3.js`. `web3.js` loads only `jayson/lib/client/browser`, which does not load `stream-json`; the vulnerable parser is not reachable. The fix is `@solana/web3.js` v3 (major), not done. |
| OBS-3 | Uploads check `Content-Length` before reading; a body without that header is read in full before the 2 MB check (platform request limits still apply). |
| OBS-4 | The RPC proxy's general per-IP budget counts a batch (≤ 20 calls) as one request; `sendTransaction` and `getProgramAccounts` are counted per call. |
| OBS-5 | Webhook URL guard is name-based (https, port 443, no IP literals, no internal names, no redirects); it does not resolve DNS. On Workers this relies on the platform not routing to private networks — not verified in this audit. |
| OBS-6 | GitHub Actions warns that `actions/checkout@v4` (Node 20) is forced onto Node 24; Rust dependency `proc-macro-error2` has a future-incompatibility warning. |

## BUG-022 — production database out of its monthly allowance (P0)

- **Symptom:** since 2026-12-22 about 02:45 UTC every query fails with code 53000, "Your account or project has exceeded
  the quota". Sign-in, profiles, alerts, uploads, support and admin do not work. Public pages, market data and quotes do.
- **Evidence:** `/api/health?ready=1` (`database: unreachable`, checked again 12-23 15:26 UTC); failed uptime runs since
  12-22 02:56; failed backups [51015198843](https://github.com/shahrozrzm/OZRAN/actions/runs/51015198843) and [51290066122](https://github.com/shahrozrzm/OZRAN/actions/runs/51290066122); job logs [51354457105](https://github.com/shahrozrzm/OZRAN/actions/runs/51354457105) and [51355794384](https://github.com/shahrozrzm/OZRAN/actions/runs/51355794384).
- **Cause (confirmed in code and logs):** the scheduled jobs queried the database every minute, so it never went to sleep.
  The free plan pays for about 400 hours a month at the smallest size; an always-awake month has 744. In 96 hours all
  3,618 successful copy-automation runs found nothing to do.
- **Not confirmed:** the usage figure, compute size and reset date (visible only in the owner's Neon console).
- **Fix:** `d76bbce` on `claude/master-overhaul`: jobs work in short slots every 30 minutes unless there is a reason to
  run; idle tabs stop asking; a clear message while the database is away. Details, trade-offs and recovery options:
  `docs/DATABASE_SLEEP.md` on that branch.
- **Numbering:** the commit message and early texts call this BUG-021, a number already used for the balance retry.
- **Status:** implemented and tested; **not deployed, not verified in production**. The deploy also needs a working database.
- **Lost data:** none known. Nothing could be stored during the outage; the last backup is run [50764003244](https://github.com/shahrozrzm/OZRAN/actions/runs/50764003244).
