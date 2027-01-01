# BUG-002 final report — error 1102 (Workers CPU limit), 2026-12-17 (final measurement 2026-12-18, §8)

Production at the time of writing: build `27d920dca049`, Cloudflare version `b6d9feb5`, Workers **Free** plan, Solana
Devnet only, Mainnet disabled.

**Not done for this report:**
- no deployment;
- no plan change;
- no purchase;
- no write to the production database;
- no change to keys or settings.

All evidence comes from read-only Workers Logs queries and from Cloudflare's own documentation.

**Status of the other open item:** BUG-005 is **VERIFIED**, accepted by the owner on 2026-12-17. The production test on
the live Worker (scenario A2, Devnet, 22:34–22:46 UTC) recorded the token exactly once, with 1 receipt and 1
transaction. Real Phantom and scenario B on production were not tested; see BUG_REGISTER.

---

## Short answers

| Question | Answer |
|---|---|
| 1. Why does the Worker hit the CPU limit? | The application needs more than 10 ms of CPU for most dynamic work. Cloudflare tolerates overruns only "infrequently" per isolate; an isolate that keeps going over is enforced, and then even small requests are killed at about 10 ms. Until 2026-12-16 23:10 UTC the main source was the every-minute background job (about 150 ms per run). Since commit 8e0ca93 that job has had 0 kills in about 24 h. What remains: the 5-minute job, fresh isolates, and sustained load (almost all of it test traffic). |
| 2. Does the Paid plan solve it or only raise the ceiling? | It raises the ceiling from 10 ms to 30 s, 3,000 times higher. The largest invocation in 7 days used 1,304 ms, so at the current code and volume this removes error 1102. It does **not** make the code faster: cold starts, latency, wasted background runs and BUG-019 stay as they are. |
| 3. Code options | Seven options, listed in §3. None of them brings the app under 10 ms with margin: a bare request already costs about 8–10 ms. They lower the kill rate; they cannot remove it on the Free plan. |
| 4. Real monthly cost | **$5 per month** (plus any tax) at the measured volume: about 230,000 requests and 16 M CPU-ms per month, against 10 M and 30 M included. Logs and Hyperdrive are also included. |
| 5. For a small test group | Free plan with guard rails, if the testers are few and not all online at once. Paid plan ($5) if many testers will use it at the same time, or if the test must not be interrupted. Paid is required before a larger group, a public beta or Mainnet. Details in §5. |

---

## 1. Exact cause, with evidence

### 1.1 How the limit works (Cloudflare documentation)

Source: `cloudflare/cloudflare-docs`, branch `production`, fetched 2026-12-17 23:01 UTC. The pages are
`workers/platform/limits`, `workers/platform/pricing`, the `isolate-cpu-flexibility` partial, `hyperdrive/platform/*`
and `observability/pricing`. `developers.cloudflare.com` is not reachable from this session.

- **CPU time per HTTP request and per Cron Trigger:** Free 10 ms; Paid 30 s by default, configurable up to 5 min.
- **Waiting is not CPU:** "Waiting on network requests (such as `fetch()` calls, KV reads, or database queries) does
  **not** count toward CPU time."
- **Enforcement:** "Each isolate has some built-in flexibility to allow for cases where your Worker infrequently runs
  over the configured limit. If your Worker starts hitting the limit consistently, its execution will be terminated
  according to the limit configured."
- **Typical cost:** "Heavier workloads that handle authentication, server-side rendering, or parse large payloads
  typically use 10-20 ms."
- **Error 1102** is the `exceededCpu` outcome. In this investigation every killed invocation was `exceededCpu`.

The exact enforcement algorithm (how much "flexibility", over what time) is **not documented**. Everything below is
measured behaviour, not a proven model of Cloudflare internals.

### 1.2 What the logs show

**Data:** Workers Logs, every invocation logged (head sampling 1), 2026-12-10 → 2026-12-17 23:20 UTC, 54,595
invocations. Read-only diagnostics on `stability-validation` (`scripts/diag-cf-analytics*.mjs`,
`scripts/diag-cf-coldstart.mjs`). Runs:
- [50178795933](https://github.com/shahrozrzm/OZRAN/actions/runs/50178795933): full analysis;
- [50180013868](https://github.com/shahrozrzm/OZRAN/actions/runs/50180013868): per-day view;
- [50180809869](https://github.com/shahrozrzm/OZRAN/actions/runs/50180809869): hourly view, background jobs;
- [50181066004](https://github.com/shahrozrzm/OZRAN/actions/runs/50181066004): hourly view, user requests;
- [50181557463](https://github.com/shahrozrzm/OZRAN/actions/runs/50181557463): per-day CPU totals.

**a) Who was killed (7 days):**

| Source | Killed | Share of all kills |
|---|---|---|
| Test tools (headless browsers, curl, scripts, load tests, uptime monitor) | about 1,630 | about 74 % |
| Background jobs (cron) | 568 of 12,094 runs (4.7 %) | about 26 % |
| Real browsers | 12 of 12,164 (0.1 %) | 0.5 % |
| Verified bots | 0 | 0 % |

**b) Kills are clustered, not random.**
- Every-minute job: a run right after a killed run was killed 24.4 % of the time (131 of 536); after a successful run,
  4.2 %.
- 5-minute job: 34.4 % (11 of 32) vs 1.1 %.

This matches "consistently over the limit → enforcement": once an isolate is being enforced, the next runs die too.

**c) Killed invocations stop near the limit, whatever their real size.** CPU used when killed:

| CPU when killed | Invocations |
|---|---|
| ≤ 10 ms | 1,415 |
| 11–15 ms | 162 |
| 16–50 ms | 543 |
| 51–200 ms | 73 |
| > 200 ms | 16 |

At the same time, successful invocations of several hundred ms pass. The limit is not applied per request; it is
applied per isolate after repeated overruns.

**d) Background-job kills do not spill over to users.** Of 1,204 user requests within 3 minutes after a killed cron
run, 0 were killed, against 4.0 % for other user requests. Cron runs and user requests run in different isolates.

**e) The every-minute job: the main historical source, fixed by 8e0ca93.** Per day:

| Day (UTC) | Runs | Killed | CPU p50 (ms) | Runs ≥ 150 ms | Total CPU (ms) |
|---|---|---|---|---|---|
| 12-11 | 1,440 | 2 (0.1 %) | 115 | 40.6 % | 298,238 |
| 12-12 | 1,440 | 70 (4.9 %) | 119 | 43.0 % | 274,131 |
| 12-13 | 1,440 | 89 (6.2 %) | 126 | 42.5 % | 261,601 |
| 12-14 | 1,440 | 103 (7.2 %) | 153 | 50.3 % | 311,472 |
| 12-15 | 1,439 | 137 (9.5 %) | 152 | 50.7 % | 305,368 |
| 12-16 | 1,440 | 135 (9.4 %) | 146 | 48.6 % | 305,176 |
| **12-17** | **1,398** | **0 (0.0 %)** | **30** | **18.7 %** | **150,490** |

Hourly, the change happens in **one hour**:
- 12-16 22h: p25 106 ms, p50 154 ms.
- 12-16 23h: p25 29 ms, p50 56 ms.
- Since then: p25 19–31 ms, p50 21–46 ms, and **0 kills in every hour** (24 hours in a row; before, 0–11 kills per
  hour).

The only deployment in that hour was **8e0ca93**, "share one Prisma client per Worker instance, connection per
request". Its deploy run [49927652531](https://github.com/shahrozrzm/OZRAN/actions/runs/49927652531) went live at about
23:10 UTC. Its commit records the reason: building a Prisma client per request cost tens of ms of CPU (in local
workerd, database routes went from about 75–100 ms to about 17 ms). Every background run is a database request, so it
paid that cost every minute.

Two caveats:
- The timing matches 8e0ca93 and no other change, but this was not proven with an A/B test.
- A warm run still uses about 20–30 ms, 2–3 times the limit, and fresh-isolate runs still use about 300–600 ms
  (hourly p90). The 0 kills mean the job is now inside Cloudflare's undocumented tolerance, not under the limit. That
  margin is unknown and could change.

**f) The 5-minute job (price alerts, monitor, curves) is unchanged and now the main background risk.**
- It runs three jobs in one invocation, so their CPU adds up: p50 215–458 ms per day, 76–98 % of runs ≥ 150 ms.
- Kills per day: 0–4.9 %. On 12-17: 1 of 280, at 22h.
- BUG-005 recovery runs in this job, so a killed run delays recovery by 5 minutes. It does not lose it: the next run
  picks it up.

**g) User requests: kills appear only in test hours.** Hourly, 12-16 21h → 12-17 23h:

| Hour (UTC) | Test-tool requests | Killed | What ran then |
|---|---|---|---|
| 12-16 22h | 522 | 173 | QA load test |
| 12-16 23h | 1,039 | 213 | QA load test (8e0ca93 measurement) |
| 12-17 03h | 1,814 | 74 | QA load test, before steps 1–2 |
| 12-17 04h | 1,706 | 655 | QA load test, before steps 1–2 |
| 12-17 08h | 1,603 | 132 | Steps 3+4 measurement (later rolled back) |
| 12-17 09h | 2,006 | 30 | Steps 3+4 measurement (later rolled back) |
| 12-17 12h | 405 | 15 | Production checks and trials |
| 12-17 13h | 152 | 2 | Production checks |
| 12-17 14h → 23h | about 530 | **0** | Light checks, BUG-005 production test |

Real browsers in the same window: 2 killed (12-16 22h), 0 in every other hour.

Since the 09:44 rollback (the CPU-relevant code that is live now), the worst hour on record is 15 of 405 (3.7 %), under test traffic. **No sustained
load test has been run on the current code**, so its behaviour under many simultaneous users is not measured.

### 1.3 Cause, in order of weight

1. **Structural.** Next.js (OpenNext) plus Prisma on Workers costs about 8–10 ms even for the lightest dynamic request.
   `/api/health` makes no database or network call and still costs p50 8 ms. Database routes and dynamic pages cost
   more, and a fresh isolate costs 150–450 ms. The Free plan's 10 ms sits at or below the app's floor.
2. **The every-minute background job, until 2026-12-16 23:10.** It ran about 150 ms every minute in the same isolates
   and kept them "consistently" over the limit: 5–10 % of runs killed per day, in bursts. Fixed in effect by 8e0ca93
   (0 kills in 24 h since).
3. **Sustained traffic from one client** (QA load tests, scripts, monitors). It produced about 74 % of all kills, at up
   to 38 % in an hour.
4. **The 5-minute job:** about 450 ms per run, 0.4–4.9 % of runs killed per day.
5. **Heavy routes:**
   - `/api/launchpad/curves/<address>`: 21.7 % kill rate, mostly under test load;
   - `/api/projects`;
   - `/api/csp-report`: p50 93 ms per report;
   - `/api/health`: 10.8 % kill rate, hit by monitors and smoke tests.

The rising kill rate of the every-minute job from 12-11 to 12-16 (0.1 % → 9.5 %) was not explained further. It stopped
with 8e0ca93.

---

## 2. Paid plan: a real fix or only a higher ceiling?

**What it changes:**
- CPU per invocation goes from 10 ms to 30 s by default (configurable up to 5 min), and the same for cron runs under
  1 h. The per-isolate "flexibility" stays, but relative to 30 s.
- The largest successful invocation in 7 days used **1,304 ms** (a background run; largest user request 1,003 ms). That
  is 23 times below 30 s.
- A killed invocation's full CPU need cannot be known, because it was cut off. But the killed ones are the same routes
  and jobs whose successful runs fit easily, and 64 % of them were cut at ≤ 10 ms.
- So **at the current code and volume, error 1102 from CPU would stop.** In 7 days, none of the 2,209 kills would be
  expected. This is not a small increase: the new ceiling is 3,000 times the old one.

**What it does not change:**
- The CPU the app uses. A fresh isolate still takes 150–450 ms of CPU, so the user still waits that long.
- Cold starts, the startup cost and page speed.
- Background runs that do nothing (most every-minute runs find 0 work).
- BUG-019, which is an upstream rate limit, not CPU.
- Memory (128 MB), Worker size (64 MiB) and startup time (1 s): the same on both plans.
- Error 1102 from **memory** (`exceededMemory`), which can still happen. It was not seen in these logs.

**New risk:** a runaway bug would now cost money instead of being killed at 10 ms. Mitigations:
- set a Workers spending limit (it covers request and CPU charges above the included amounts);
- lower `limits.cpu_ms` in `wrangler.jsonc` from 30 s to, for example, 2–5 s, still 2–4 times above the largest
  invocation seen.

**Conclusion:** for error 1102 itself, the Paid plan is a real fix, not just a little more room. It does not fix the
code's cost; the code still needs the optimisations below for speed, and to keep the bill inside the included
amounts as traffic grows.

---

## 3. Code optimisation and fewer unnecessary runs

None of these was implemented or deployed. Each needs the owner's approval to deploy.

| # | Option | Expected effect (from the logs) | Risk | Removes 1102 on Free? |
|---|---|---|---|---|
| 1 | **No load tests or long probes against production**: run them on a preview Worker or local workerd | Removes the source of about 74 % of 7-day kills, and of all 908 user-facing kills on 12-17 (0 came from real browsers) | None (process only) | No, but it removes most of what was seen |
| 2 | **Split the 5-minute job** into three cron triggers (for example `*/5`, `1-59/5`, `2-59/5`), one job each | Each invocation carries about one third of today's ~450 ms (estimate: per-job CPU is not logged). A kill then loses one job, not three. Free allows 5 triggers per account; 2 are used (other Workers on the account not checked) | Low (`worker.ts`, `wrangler.jsonc`) | No: each job is still above 10 ms |
| 3 | **Skip empty every-minute runs before loading Next.js** (a cheap check for due work in `worker.ts`) | 8,088 of about 9,500 runs had 0 active automations and every run had 0 webhooks due. Those runs would cost a few ms instead of 20–30 ms, saving most of the job's 150,000 CPU-ms per day | Medium (copy-trading executor path; must never skip due work) | Mostly; this job already has 0 kills since 8e0ca93 |
| 3b | **Or run the every-minute job every 2 minutes** | Half the runs and half the CPU | Product decision: copy trades and webhooks wait up to 2 min | No |
| 4 | **Startup warm-up (step 4) again, with a 50/50 gradual deployment** | Measured before: the first `/api/me` on a fresh isolate went from 158–173 ms to 3–12 ms, p90 149 → 11 ms. Fresh isolates are the p90 tail of both jobs and of user requests | Medium: rolled back once on ambiguous evidence, and startup went up to 275 ms (limit 1 s) | No, but it cuts the largest invocations |
| 5 | **`/api/csp-report`**: sample or rate-limit reports | p50 93 ms each, 2.6 % of all CPU | Low (less CSP telemetry) | No |
| 6 | **`/api/launchpad/curves/<address>`**: cache for a few seconds | 21.7 % kill rate under test load | Low to medium: price data a few seconds older; must show its freshness | No |
| 7 | **`/api/health` checks**: keep the uptime monitor at 15 min; point smoke tests and external monitors at a static page where they only need "up" | 10.8 % kill rate on this route, all from monitors and tests | Low | No |

**Why code alone cannot settle it on the Free plan:**
- The lightest dynamic request already costs about 8–10 ms (`/api/health` p50 8 ms after steps 1–2).
- 37.5 % of successful user requests are above 10 ms.
- A fresh isolate costs 150–450 ms.
- Removing Next.js or Prisma from the request path would be a rewrite, which is out of scope (no new features). Its
  result would also be uncertain.

The options lower the kill rate. They do not give a margin under 10 ms.

**Suggested order if the owner approves code work:** 1 (now, no deploy), then 2 and 7, then 4 with a 50/50 test, then 3.

---

## 4. Real monthly cost and the Paid plan's limits

### Measured volume (Workers Logs, all invocations)

| Day (UTC) | Invocations | CPU, all invocations (ms) | Of which background jobs |
|---|---|---|---|
| 12-11 | 6,761 | 418,055 | 360,883 |
| 12-12 | 23,881 | 827,545 | 379,360 |
| 12-13 | 2,871 | 426,706 | 371,107 |
| 12-14 | 2,196 | 472,903 | 431,560 |
| 12-15 | 2,074 | 454,547 | 423,334 |
| 12-16 | 4,768 | 592,256 | 423,239 |
| 12-17 (to 23:20) | 11,260 | 605,074 | 268,836 |
| **7 days** | **53,811** | **3,797,086** | |
| **Per month (× 30 / 7)** | **about 231,000** | **about 16.3 M** | |

The background jobs alone are now about 270,000 CPU-ms per day, about 8 M per month. That is a fixed base, whatever
the traffic.

### Workers Paid (Standard) price and limits

| Item | Paid plan | Current use | Charge |
|---|---|---|---|
| Subscription | $5.00 per month minimum | — | $5.00 |
| Requests | 10 M per month included, then $0.30 per million | about 0.23 M | $0 |
| CPU time | 30 M CPU-ms per month included, then $0.02 per million | about 16 M | $0 |
| Duration (wall time) | not charged | — | $0 |
| Workers Logs | 50 GB ingestion + 10 GB-month storage per cycle included, then $0.25 per GB and $0.10 per GB-month; 7-day retention | under 1 GB per month (about 1.75 KB × 10–15k events per day) | $0 |
| Hyperdrive | included; origin connections about 20 (Free) → up to 1,500 (Paid) | — | $0 |
| Subrequests (outgoing calls) | not charged; limit 10,000 per request (Free 50) | — | $0 |
| **Total** | | | **$5.00 per month, plus any tax** |

**Limits on Paid:**
- CPU 30 s default per request and per cron run under 1 h (up to 5 min); 15 min for cron intervals of 1 h or more;
- memory 128 MB per isolate;
- Worker size 64 MiB;
- startup 1 s;
- 1,000 cron triggers per account (Free: 5);
- 500 Workers;
- no daily request limit (Free: 100,000 per day; the busiest day here was 23,881).

**When the bill would go above $5:**
- **CPU:** above 30 M CPU-ms per month. With about 8 M from the background jobs, user traffic would need about 22 M per
  month, roughly 730,000 CPU-ms per day. That is about 1.6 times the heaviest QA day (448,000 CPU-ms of user requests
  on 12-12), every day. Even 60 M CPU-ms would add only $0.60.
- **Requests:** above 10 M per month, about 330,000 per day, 14 times the busiest day.
- **Estimate for a 10–20 person test group:** about 0.1–0.3 M requests and 9–12 M CPU-ms per month, so **$5**.

**Other costs not covered here:** the Neon database plan and any domain. They are unchanged by this decision.

---

## 5. Recommendation for a small test group

This is an engineering judgment from the evidence above. It is not a guarantee.

**What the data supports today, on the Free plan with the live code (last ~24 h):**
- 0 real-browser kills;
- 0 every-minute background kills;
- 1 kill in about 290 runs of the 5-minute job;
- user-facing kills only while test tools sent sustained traffic.

**What is not known:** how the current code behaves with many people online at once. No load test has been run on it,
and test traffic from one machine was killed at rates up to 3.7 % per hour on this code and up to 38 % on earlier
code.

### Decision rule

| Situation | Sensible path |
|---|---|
| Small Devnet group (about 10–20 people), using it at different times, a short retry is acceptable | **Stay on the Free plan, with the guard rails below.** The current data shows near-zero user-facing errors. |
| Testers online at the same time (a scheduled test session), or the test must not be interrupted, or results will be judged on reliability | **Workers Paid ($5 per month)**. It is the only option that removes error 1102 with certainty, it needs no code change or deploy, and it can be downgraded later. |
| Larger group, public beta, or Mainnet | **Paid is required.** BUG-002 is a P1 blocker for those in PRODUCTION_READINESS. |

### Guard rails if staying on Free

1. No load tests or long probe loops against production during the test period (option 1).
2. Testers are told that a page may occasionally fail and a refresh usually works. Writes are idempotent, so a retry
   does not create duplicates (checked for token creation, trades and sign-in).
3. A daily read-only check (`production-analytics.yml`, mode `coldstart`) of real-browser kills and background-job kills.
4. **Switch threshold, agreed in advance:** move to Paid if any of these happens:
   - real-browser kills above 1 % on any day;
   - more than 2 killed 5-minute runs in a row;
   - any tester reports repeated 1102 pages.
5. Optional, each with its own deploy approval: options 2 and 7 (low risk), then option 4 with a 50/50 test.

**Owner's earlier position:** "no paid plan" (2026-12-17). The recommendation respects it for the small-group case
and names the conditions under which Paid becomes the better choice.

---

## 6. Owner decision and test-period runbook (2026-12-18)

**Decision (owner, 2026-12-18):** start the small Devnet test group on the **Free plan with the guard rails** of §5.
No purchase and no plan change were made. Nothing was deployed for this.

### Baseline at the start

Run [50193031447](https://github.com/shahrozrzm/OZRAN/actions/runs/50193031447), last 24 h, 2026-12-17 00:31 →
12-18 00:31 UTC:

| Kind | Invocations | Killed |
|---|---|---|
| Real browsers | 573 | 0 (0.0 %) |
| Test tools and monitors | 9,020 | 908 (10.1 %), all from QA load before the test period |
| Every-minute job | 1,440 | 0 (0.0 %) |
| 5-minute job | 288 | 1 (0.3 %); longest run of killed jobs: 1 |

Verdict: **GUARD RAILS: OK** (no log threshold crossed).

### Rules for the test period

1. **No load tests against production.**
   - Not allowed against production: the QA load scripts (mixed-load and probe loops), and repeated trial loops such as
     the BUG-008 and BUG-019 trials. Run them in local workerd or on a preview Worker.
   - Still allowed:
     - the deploy smoke test;
     - the uptime monitor (scheduled every 15 minutes, unchanged; in practice GitHub ran it 5 times in 24 h, BUG-020);
     - single manual checks;
     - read-only Workers Logs queries, which do not call the Worker.
   - The browser matrix runs against a local server in CI, not against production.
2. **Tester notice** (to be sent by the owner):
   > This is a test version on Solana Devnet (a test network; no real money). Sometimes a page may show an error such
   > as "Worker exceeded resource limits" (error 1102). If that happens, wait a few seconds and refresh the page.
   > Refreshing does not repeat a transaction you have already signed: a signed token creation or trade is recorded
   > once, sometimes only after a few minutes (up to about 10). Before signing the same action again, check My Tokens
   > or your history first. If the same page fails several times in a row, please send us the page address and the
   > time.
3. **Daily check (read-only).**
   - Command:
     `gh workflow run production-analytics.yml -R shahrozrzm/OZRAN --ref stability-validation -f mode=coldstart -f hours=48`.
   - Read the "guard rails" block at the end of the log; it is also on the run's summary page.
   - A scheduled task runs it every day at 04:41 UTC. The same task checks the nightly database
     backup.
4. **Switch threshold, agreed.** Any one of these means the owner is asked to move to the Paid plan:
   - real-browser kills above 1 % in the last 24 h (a sample under 100 requests is flagged as small);
   - more than 2 killed 5-minute runs in a row;
   - a tester reports repeated 1102 pages.

   Crossing a threshold triggers a report with the evidence. The plan is not changed automatically: the purchase is
   the owner's.
5. **Code options** 2 and 7 (§3): prepared and, with owner approval, deployed on 2026-12-18 with the split switch off (§7). The split was switched on in a second approved deploy at 05:02 UTC; from then on the daily check's "cron slots" carry the monitor and the curve upkeep (§7 deploy 2).

### Daily checks

Read-only, from the daily scheduled check (`production-analytics.yml`, mode `coldstart`, last 24 h at the time of the run).

| Date (UTC) | Run | Real browsers: requests / killed | Every-minute job killed | 5-minute job killed | Longest killed run | Verdict | Nightly backup | Notes |
|---|---|---|---|---|---|---|---|---|
| 2026-12-18 04:41 | [50226587068](https://github.com/shahrozrzm/OZRAN/actions/runs/50226587068) | 706 / 0 | 0 of 1,440 | 1 of 288 (12-17 22:15, before the test period) | 1 | OK | Scheduled run not started yet (GitHub delay, BUG-020); manual runs of 12-17 passed | 0 kills of any kind since the test period began (12-18 00:31). Test-tool kills (218) are all from 12-17 QA hours. Deploy 1 of options 2 and 7 is live: the two new triggers fired 5 times, no-op, 0 ms CPU each |
| 2026-12-19 04:47 | [50445177963](https://github.com/shahrozrzm/OZRAN/actions/runs/50445177963) | 2,366 / 0 | 0 of 1,440 | 0 of 288 | 0 | OK | Not started at 04:47 (GitHub delay, BUG-020). Ran at 07:52, 5.6 h late: [50462086426](https://github.com/shahrozrzm/OZRAN/actions/runs/50462086426) passed, 64 tables, 723 rows (= source), restore and decrypt checks OK | Window 12-18 04:47 → 12-19 04:47. Tools and monitors 1,240 / 0. Cron slots 0 of 576 killed (monitor 0 of 288, curves 0 of 288); cron run [50445184473](https://github.com/shahrozrzm/OZRAN/actions/runs/50445184473). The release deploy `03a8fbf` went live at 04:41:47, 6 minutes before the end of this window |
| 2026-12-20 04:42 | [50582071901](https://github.com/shahrozrzm/OZRAN/actions/runs/50582071901) | 1,050 / 0 | 0 of 1,441 | 0 of 288 | 0 | OK | Not started at 04:45 (GitHub delay, BUG-020). Ran at 08:08, 5.9 h late: [50600064325](https://github.com/shahrozrzm/OZRAN/actions/runs/50600064325) passed, 64 tables, 726 rows (= source), restore and decrypt checks OK | Window 12-19 04:42 → 12-20 04:42, the first full day on release `03a8fbf`; no deploy since. Tools and monitors 134 / 0. Cron slots 0 of 576 killed (monitor 0 of 288, curves 0 of 288); cron run [50582073685](https://github.com/shahrozrzm/OZRAN/actions/runs/50582073685): CPU p50 price-alerts 209 ms, monitor 272 ms, curves 370 ms, every minute 22 ms. One every-minute invocation has no outcome recorded in the logs (CPU under 10 ms); the guard-rail count does not show it as killed. Visitors (first visitor count, run [50603645557](https://github.com/shahrozrzm/OZRAN/actions/runs/50603645557), window 12-19 08:46 → 12-20 08:46): 4 unique visitors, 5 visits, 16 full page loads, 699 requests |
| 2026-12-21 | not run | not measured | not measured | not measured | not measured | none | Ran at 08:51, 6.6 h late: [50764003244](https://github.com/shahrozrzm/OZRAN/actions/runs/50764003244) passed. **Last good backup** | No analytics run exists for this day, so nothing is claimed for it |
| 2026-12-22 | not run | not measured | not measured | not measured | not measured | none | **Failed**: [51015198843](https://github.com/shahrozrzm/OZRAN/actions/runs/51015198843) at 08:51 | The production database stopped answering at about 02:45 UTC (BUG-022). No analytics run exists for this day |
| 2026-12-23 14:20 | [51354457105](https://github.com/shahrozrzm/OZRAN/actions/runs/51354457105) | 115 / 0 | 0 of 1,440 (1,157 ended with an exception: database down) | 0 of 288 | 4 (curves slot, ended 12-22 17:43) | **THRESHOLD CROSSED** | **Failed**: [51290066122](https://github.com/shahrozrzm/OZRAN/actions/runs/51290066122) at 08:46 | Window 12-22 14:20 → 12-23 14:20. Cron slots 84 of 591 killed, all curves (24 over CPU, 60 over wall time; 13 more cancelled); monitor 0 of 288. Cron run [51354463587](https://github.com/shahrozrzm/OZRAN/actions/runs/51354463587). Explained by the outage: the curves job waits for a database that does not answer. It says nothing about the split, so no change to the split is recommended. Visitors: 3 unique, 3 visits, 2 full page loads |
| 2026-12-24 04:41 | [51511212700](https://github.com/shahrozrzm/OZRAN/actions/runs/51511212700) | 898 / 0 | 0 of 1,440 (816 ended with an exception: database down) | 0 of 288 | 4 (curves slot, ended 12-23 09:08) | **THRESHOLD CROSSED**, by the outage only; 0 kills since the database came back | Today's scheduled run not started at 04:41 (GitHub delay, BUG-020). Latest: manual run [51443428998](https://github.com/shahrozrzm/OZRAN/actions/runs/51443428998), 12-23 21:34, passed. No scheduled run on the new database yet | Window 12-23 04:41 → 12-24 04:41. Database up (29 ms). Cron slots 61 of 577 killed, all curves (17 over CPU, 44 over wall time), all before the recovery at about 21:18; monitor 0 of 288. Last 7 h: 0 killed and 0 exceptions on every trigger (420 + 3 x 84 runs; run [51511397065](https://github.com/shahrozrzm/OZRAN/actions/runs/51511397065)). 24 h cron run [51511222765](https://github.com/shahrozrzm/OZRAN/actions/runs/51511222765): CPU p50 of runs that did work: price-alerts 322, monitor 407, curves 409 ms. Tools and monitors 77 of 795 killed, all at 21h on `50440c6` (our own burst). Release `cfd40fb`: 0 kills. 11 unique visitors, 12 visits; 9 of them at 23h, when the CI and live checks after the deploy ran, so most are probably tests. Keep the split on |
| 2026-12-25 04:41 | [51726250904](https://github.com/shahrozrzm/OZRAN/actions/runs/51726250904) | 1,070 / 0 | 0 of 1,440 | 0 of 288 | 0 | OK | Today's scheduled run not started at 04:41 (BUG-020). Latest: scheduled [51549284651](https://github.com/shahrozrzm/OZRAN/actions/runs/51549284651) 12-24 08:50 and manual [51679947747](https://github.com/shahrozrzm/OZRAN/actions/runs/51679947747) 22:40, both passed | Release `0c4dd2b` since 00:29. Slots: monitor 0 of 287, curves 0 of 288 (cron run [51726259399](https://github.com/shahrozrzm/OZRAN/actions/runs/51726259399)). Visitors 16 addresses, our tests among them. Database ok, 29 ms |
| 2026-12-26 04:41 | [51898164398](https://github.com/shahrozrzm/OZRAN/actions/runs/51898164398) | 359 / 0 | 0 of 1,440 | 0 of 288 | 0 | OK | Today's scheduled run not started at 04:41 (BUG-020). Latest: scheduled [51759232628](https://github.com/shahrozrzm/OZRAN/actions/runs/51759232628) 12-25 08:59 and manual [51808019468](https://github.com/shahrozrzm/OZRAN/actions/runs/51808019468) 15:35, both passed | Release `fb7fee3` since 03:57. Slots: monitor 0 of 288, curves 0 of 288 (cron run [51898172160](https://github.com/shahrozrzm/OZRAN/actions/runs/51898172160)). Visitors 7 addresses, our tests among them. Market 502: 6 of 151 (run [51898179833](https://github.com/shahrozrzm/OZRAN/actions/runs/51898179833)) |
| 2026-12-27 04:41 | [52058214126](https://github.com/shahrozrzm/OZRAN/actions/runs/52058214126) | 451 / 0 | 0 of 1,440 | 0 of 288 | 0 | OK | Today's scheduled run not started at 04:41 (BUG-020). Latest: scheduled [51922906051](https://github.com/shahrozrzm/OZRAN/actions/runs/51922906051) 12-26 08:38, passed | Release `e1c04f6` since 01:18. Slots: monitor 0 of 288, curves 0 of 288 (cron run [52058223445](https://github.com/shahrozrzm/OZRAN/actions/runs/52058223445)). Tools: 8 of 1,306 killed, all in our own too fast check of 12-26 20:00 (BUG-061). Visitors 20 addresses, perhaps some of our tests among them. Market 502: 17 of 196 (run [52058231735](https://github.com/shahrozrzm/OZRAN/actions/runs/52058231735)). Database ok, 52 ms |
| 2026-12-28 04:41 | [52226065295](https://github.com/shahrozrzm/OZRAN/actions/runs/52226065295) | 2,190 / 210 | 0 of 1,440 | 0 of 288 | 0 | **Crossed (9.6 %) by one scanning program in 14 s; 0 without it (BUG-141)** | Today's scheduled run not started at 04:41 (BUG-020). Latest: scheduled [52083685725](https://github.com/shahrozrzm/OZRAN/actions/runs/52083685725) 12-27 08:48, passed | Release `8140ac6` since 12-27 23:24, Mainnet on. Slots: monitor 0 of 288, curves 0 of 288 (cron run 52226074756) |
| 2026-12-29 04:41 | [52450726663](https://github.com/shahrozrzm/OZRAN/actions/runs/52450726663) | 367 / 0 | 0 of 1,441 | 0 of 288 | 0 | OK | Not started at 04:42 (GitHub delay, BUG-020). Last: 12-28 09:48, passed | Tools and monitors 932 / 0. Cron slots 0 of 576 killed. 26 jobs answered 500 at ten full hours because the database woke too slowly (BUG-148), not a stop |
| 2026-12-30 04:41 | [52680946429](https://github.com/shahrozrzm/OZRAN/actions/runs/52680946429) | 651 / 0 | 0 of 1,440 | 0 of 288 | 0 | OK | Not started at 04:42 (GitHub delay, BUG-020). Last: 12-29 21:51 by hand from `main`, passed | Tools and monitors 429 / 0. Cron slots 0 of 576 killed. No failed job. Monitor job CPU p50 427 ms (408 the day before); the clean-up of 03:31 ran, 979 ms, not killed |
| 2026-12-31 04:41 | [52903209532](https://github.com/shahrozrzm/OZRAN/actions/runs/52903209532) | 348 / 0 | 0 of 1,440 | 0 of 288 | 0 | OK | Not started at 04:42 (GitHub delay, BUG-020). Last: 12-30 09:18 scheduled from `main`, passed | Tools and monitors 1,421 / 0. Cron slots 0 of 576 killed. No failed job. Monitor job CPU p50 416 ms (427 the day before); the clean-up of 03:31 ran, 308 ms, not killed |
| 2027-01-01 04:41 | [53089939823](https://github.com/shahrozrzm/OZRAN/actions/runs/53089939823) | 169 / 0 | 0 of 1,440 | 0 of 288 | 0 | OK | Not started at 04:42 (GitHub delay, BUG-020). Last: 12-31 09:24 scheduled, passed | Tools and monitors 140 / 0. Cron slots 0 of 576 killed. No failed job. Monitor job CPU p50 400 ms (416 the day before); the clean-up of 03:31 ran, 333 ms, not killed |

**Visitor count (added 2026-12-20, owner request).** The `coldstart` mode now ends with a `-- visitors` block for the last 24 h: unique visitors, visits (a new visit after 30 minutes without requests), full page loads (`sec-fetch-mode: navigate`, not `/api/`), requests, and visitors per hour. Method: real-browser requests only (the same rule as the guard rails); a visitor is one network address, hashed with a random salt made for each run. The address, the hash and the salt are never printed, written or kept, so two runs cannot be linked. Limits: several people behind one address count as one; one person on two networks (phone data, VPN) counts as two; a test run with a desktop or phone browser profile counts as a visitor. In-app page changes are not full page loads, so page loads undercount pages seen.

---

## 7. Options 2 and 7: prepared on a branch, then deployed in two steps (2026-12-18)

The owner asked for options 2 and 7 to be prepared. They are on branch `bug002-options-2-7` (from production
27d920d), one commit each:
- 61b30c1: option 7;
- 7db3c72: option 2.

**Deploy 1 is done** (approved by the owner): both commits went live at 04:23 UTC, with `CRON_SPLIT` off. The results
are under [Deploy 1 results](#deploy-1-results-2026-12-18-split-off).

**Deploy 2 is done** (approved separately): 16067ef switched `CRON_SPLIT` on at 05:02 UTC. The results are under
[Deploy 2 results](#deploy-2-results-2026-12-18-split-on). The per-job CPU did not fall to a third; see there.

### Option 2: the monitor and the curve upkeep get their own Cron Triggers

- **Change:**
  - Two triggers are added, one and two minutes after each 5-minute run: minutes `1,6,11,…,56` and `2,7,12,…,57`.
  - The jobs per trigger are in `src/lib/server/cron-plan.ts`.
  - The account then has 4 triggers of the Free plan's 5. A read-only check (run
    [50217549728](https://github.com/shahrozrzm/OZRAN/actions/runs/50217549728)) showed one Worker with 2 triggers.
- **Safety switch:** the new triggers do nothing until the Worker variable `CRON_SPLIT` is `"on"`.
  - Reason: wrangler uploads the code first and the schedules second. If the schedules update failed, split code would
    never run the monitor (which also records token creations whose page was closed, BUG-005) or the curve upkeep.
  - With the switch off, behaviour is exactly as today.
  - An unknown trigger now runs nothing. Before, it fell through to the copy-trading executor.
- **Checked:**
  - unit tests (`tests/unit/cron-plan.test.ts`): every job runs on exactly one trigger in both switch states, and the
    triggers in `wrangler.jsonc` match the plan;
  - local workerd, switch off: the 5-minute trigger ran price-alerts, monitor and curves; the two new triggers ran
    nothing; the every-minute trigger ran copy-automation and webhooks;
  - local workerd, switch on: one job per trigger; an unknown trigger ran nothing;
  - full test suite: 128 files, 699 passed, 1 skipped; `tsc` and eslint clean.
- **Not measured before deploy:** the CPU of each job on Cloudflare. The estimate (about a third of today's ~450 ms
  each) was not verified. Each job will still be above 10 ms, so this lowers kills; it cannot remove them.
  - **Measured after deploy 2:** the estimate was wrong. Each job alone costs about 290–360 ms (p50), not ~150 ms.
    See [Deploy 2 results](#deploy-2-results-2026-12-18-split-on).
- **Rollout, two deploys:**
  1. Deploy the branch as it is (switch off). Then confirm in Workers Logs that both new triggers fire every 5 minutes
     with exactly these strings; the daily check now lists them as "cron slots". **Done 2026-12-18; see below.**
  2. Set `"CRON_SPLIT": "on"` in `wrangler.jsonc` (and change the test that requires it off) and deploy. Then confirm
     that price-alerts, monitor and curves each log once every 5 minutes. **Done 2026-12-18; see below.**
  - Rollback: revert the commit. The old code runs all three jobs on the 5-minute trigger.

### Option 7: re-scoped after checking who calls the health endpoints

The report's §3 assumed that monitors and smoke tests were the main callers of `/api/health`. The code and the logs
say otherwise:

| Caller | What it calls |
|---|---|
| Uptime monitor | `/`, `/fa/app/trade`, `/api/status`, `/api/trade/fee` (not `/api/health`); and GitHub ran it only 5 times in 24 h (BUG-020) |
| Deploy smoke test | `/api/health` and `/api/status`, a few times per deploy |
| Status page in the browser | polls `/api/status` every 30 s while open |
| Most of the 963 `/api/health` requests of the 7 days | QA probe loops, now not allowed against production (§6) |

`/api/health` used 1.0 % of all CPU and `/api/status` 0.8 % (run 50178795933).

- **Change:** `GET /api/health` (liveness, without `?ready`) is answered by the Worker entry without starting Next.js.
  - The body is the same as the Next.js route's.
  - The build id and Mainnet switch are written at build time to `.open-next/ozran-build.json`, from the environment
    Next.js inlines.
  - HEAD and `?ready=1` (database check) still go to the route.
  - The smoke test still runs the app through `/api/status`.
  - Purpose: an external uptime pinger (the BUG-020 fix, if the owner adds one) would cost almost no CPU instead of
    p50 9 ms on every ping.
- **Checked:**
  - unit tests (`tests/unit/edge-fast-health.test.ts`), including field-by-field parity with the real route;
  - local workerd build (build id `27d920dca049`): the fast answer and the route's `?ready=1` answer report the same
    build and Mainnet values. The only header differences are Next's `Vary` header and chunked encoding.
- **Not done:** caching `/api/status`. It already shares its checks for 20 s, and its per-request rate limit (a
  database write) is a security control; it was left alone.
- **Expected effect today: small** (about 1 % of CPU). Its value is for an external pinger.
- **Measured after deploy 1:** 0–2 ms CPU per request (6 requests); see below.

### Deploy 1 results (2026-12-18, split off)

- **Deploy:** `main` fast-forwarded 27d920d → 7db3c72 (owner approval: "اره Deploy اول رو انجام بده",
  "yes, do the first deploy"). Run [50223554489](https://github.com/shahrozrzm/OZRAN/actions/runs/50223554489):
  - gate passed;
  - schedules deployed with the code at 04:23:38 UTC;
  - Cloudflare version `d0231d1e`;
  - smoke test passed on its first attempt.

  Browser matrix run 50223554499 passed. Details: BUG_REGISTER "Production deployment 5".
- **Triggers registered:** run [50227059715](https://github.com/shahrozrzm/OZRAN/actions/runs/50227059715) (`MODE=schedules`).
  Worker `ozran` has 4 triggers, exactly the 4 strings in `wrangler.jsonc`. The account has 4 of the 5 the Free plan allows.
- **Scheduled jobs in the last hour (04:47 UTC):** run [50227222617](https://github.com/shahrozrzm/OZRAN/actions/runs/50227222617) (`MODE=cron`):
  - every-minute: 60 runs, all ok, copy-automation and webhooks each logged 60 times; CPU p50 24 ms.
  - 5-minute: 12 runs, all ok. Every run logged price-alerts, monitor and curves with status 200, including the runs
    after the deploy. CPU p50 472 ms, p90 802 ms. This is the same ~450 ms per run as in §1.
  - minutes `1,6,…,56`: 4 runs; minutes `2,7,…,57`: 3 runs. All ok, no log lines, CPU 0 ms. The triggers fire and do
    nothing, as designed with the switch off.
- **`/api/health` CPU:** run [50227213784](https://github.com/shahrozrzm/OZRAN/actions/runs/50227213784) (`MODE=trials`).
  Six single requests, 3 s apart, all on version `d0231d1e`:
  - CPU 2, 2, 1, 0, 0, 1 ms;
  - wall 3, 2, 1, 0, 0, 2 ms;
  - all 200, build `7db3c727c46f`, `mainnetEnabled: false`.

  Before this deploy the route cost p50 8–9 ms. Six requests are a small sample.
- **Not measured in deploy 1:** the CPU of each 5-minute job on its own. That is measured under deploy 2 below.

### Deploy 2 results (2026-12-18, split on)

- **Deploy:** approved separately by the owner ("اره Deploy دوم رو انجام بده", "yes, do the second deploy").
  - Commit 16067ef sets `"CRON_SPLIT": "on"` in `wrangler.jsonc` vars and changes the test to require it on. No other change.
  - Checked before the push:
    - full test suite: 128 files, 699 passed, 1 skipped; `tsc` and eslint clean;
    - local workerd, reading the switch from `wrangler.jsonc` (not from a command-line flag): `*/5` ran price-alerts
      only; minutes `1,6,…` ran monitor; minutes `2,7,…` ran curves; every-minute ran copy-automation and webhooks;
      `1-59/5` ran nothing.
  - `main` fast-forwarded 7db3c72 → 16067ef. Deploy run [50228398335](https://github.com/shahrozrzm/OZRAN/actions/runs/50228398335):
    - gate passed; no pending migrations;
    - `env.CRON_SPLIT ("on")` in the upload; the 4 schedules deployed at 05:02:26 UTC;
    - Cloudflare version `40f5fd91`;
    - smoke test passed on its first attempt (build `16067efbac99`).

    The upload reported a startup time of 66 ms, against 16 ms in deploy 1. Only a variable changed, so this is
    probably measurement variance.
  - Browser matrix run 50228398305 passed.
- **Triggers:** run [50229260631](https://github.com/shahrozrzm/OZRAN/actions/runs/50229260631) (`MODE=schedules`): the same 4 triggers on `ozran`.
- **Jobs after the switch:** run [50231261251](https://github.com/shahrozrzm/OZRAN/actions/runs/50231261251) (`MODE=cron`, 05:04–05:19 UTC, only the new version):

  | Trigger | Runs | Outcome | Job logged | CPU ms (each run) | p50 |
  |---|---|---|---|---|---|
  | `*/5 * * * *` | 3 | all ok, 200 | price-alerts only | 248, 289, 291 | 289 |
  | minutes `1,6,…,56` | 3 | all ok, 200 | monitor only | 273, 321, 528 | 321 |
  | minutes `2,7,…,57` | 3 | all ok, 200 | curves only | 22, 363, 377 | 363 |
  | `* * * * *` | 16 | all ok, 200 | copy-automation + webhooks | p50 49, p90 642 | 49 |

  Each job ran exactly once per 5 minutes, on its own trigger.
- **What this shows, honestly:**
  - **Per invocation:** the largest cron invocation fell from ~470 ms (p50, all three jobs together) to ~290–360 ms.
    That is a cut of about a quarter to a third, not the two thirds estimated. A killed run now loses one job instead of three.
  - **In total:** the three jobs now use about 970 ms every 5 minutes (sum of the p50s), against ~470 ms before. That
    is roughly double.
  - **Likely reason:** each invocation pays its own start-up cost (loading the app and the database client), which the
    three jobs used to share. One curves run cost only 22 ms, which suggests most of each run's CPU is that start-up
    cost, not the job itself. This is an inference, not measured directly.
  - **Sample:** 3 runs per job is small.
- **Effect on error 1102: unknown yet.**
  - Each invocation is lower, which helps if Cloudflare judges each invocation on its own.
  - Total CPU over the limit is higher, which hurts if it judges the isolate's accumulated use.
  - Cloudflare does not document which (§1.1).
  - The daily check (§6) counts kills per trigger, including the two slots ("cron slots"). Its streak rule (more than
    2 killed runs in a row) applies to each slot trigger as well.
- **Cost:** none on the Free plan. On the Paid plan, ~970 ms × 288 runs a day is about 8.4 million CPU-ms a month. That
  is within the 30 million included.
- **Decision point:** after the next daily checks, compare kills per job against the split-off baseline (1 killed
  5-minute run of 288 in the 24 h before the test period).
  - If kills on the slots rise, go back with one deploy (`CRON_SPLIT` set to anything but "on", or revert 16067ef).
    That deploy needs the owner's approval.
- **Owner decision (2026-12-18, after deploy 2):** keep the split on until the next daily check (2026-12-19 04:41 UTC).
  That check compares kills per trigger with the split-off baseline and gives a recommendation. Switching the split
  off stays a deploy that needs the owner's approval.

#### 24-hour result (daily check, 2026-12-19)

Run [50445184473](https://github.com/shahrozrzm/OZRAN/actions/runs/50445184473) (`MODE=cron`, 24 h, 12-18 04:47 → 12-19
04:47 UTC; read-only). The split went on at 05:02 on 12-18, so the first 3 five-minute runs of the window (04:50, 04:55,
05:00) still ran all three jobs together, and the two slots did nothing at those times.

| Trigger | Runs | Killed | Longest killed streak | Job logged | CPU ms p50 (p90) |
|---|---|---|---|---|---|
| `*/5 * * * *` | 288 | **0** | 0 | price-alerts (285); all three jobs (3, before the split) | 240 (328); the 3 combined runs 436 |
| minutes `1,6,…,56` | 288 | **0** | 0 | monitor (285); nothing (3, before the split) | 316 (680) |
| minutes `2,7,…,57` | 288 | **0** | 0 | curves (285); nothing (3, before the split) | 371 (595) |
| `* * * * *` | 1,440 | **0** | 0 | copy-automation + webhooks | 27 (353) |

- **Against the split-off baseline:** 1 killed five-minute run of 288 in the 24 h before the test period (run
  50193031447), and 0 kills from 12-18 00:31 to 05:02. With the split on: 0 killed of 864 five-minute-family runs
  (288 + 288 + 288), and 0 of 1,440 every-minute runs.
- **What it shows:** no kill on any trigger in 24 h. A baseline of 1 in 288 is too rare for one day to prove the split
  is better; it does show the split is not worse, although each job now pays its own start-up cost (total CPU per
  5 minutes about 930 ms by the p50s, against about 470 ms before).
- **Recommendation: keep the split on.** Keeping it on needs no change and no deploy. Switching it off would be a deploy
  with no measured benefit. The daily check keeps counting kills per trigger.
- **Status of F-4:** recommendation given; the owner's decision on 12-18 (keep it on) stays in force unless the owner
  says otherwise.

---

## 8. Final stabilization: start-up CPU vs job work, measured (2026-12-18, 21:45–22:05 UTC)

Scope: BUG-002 only.
- Production: build `4b7be67787d7`, Cloudflare version `ea9fa59a`, Workers **Free** plan, Devnet only, Mainnet off.
- Nothing changed in production: no deploy, no plan change, no purchase, no database write, no change to keys or settings.
- Every number below comes from read-only Workers Logs and GraphQL queries.

**Runs.** All use `production-analytics.yml` on `stability-validation`:

| Run | Mode | Window |
|---|---|---|
| [50394988569](https://github.com/shahrozrzm/OZRAN/actions/runs/50394988569) | `cron` | 24 h |
| [50395267445](https://github.com/shahrozrzm/OZRAN/actions/runs/50395267445) | `full` | 24 h |
| [50395988031](https://github.com/shahrozrzm/OZRAN/actions/runs/50395988031) | `cronwork` (new) | 24 h |
| [50396389040](https://github.com/shahrozrzm/OZRAN/actions/runs/50396389040) | `timeline` (new) | 168 h |
| [50397040857](https://github.com/shahrozrzm/OZRAN/actions/runs/50397040857) | `cronwork`, rerun after a sort fix in its section 5 | 24 h |

**The two new modes** (commits cb2e9b2 and 59dcf8e, read-only, aggregates only):
- `cronwork` separates start-up CPU from the jobs' own work.
- `timeline` lists kills per hour and per Worker version.

### 8.1 Kills now

- **Workers Logs, 12-17 21:48 → 12-18 21:47 UTC:**
  - 6,272 invocations, **1 killed** (0.016 %).
  - The killed run was the 5-minute run at 12-17 22:15. At that time the three jobs still shared one invocation (before the split). It stopped at 187 ms of CPU and 2,693 ms of wall time.
  - Fetch: 4,128 invocations, **0 killed**.
    - Real browsers: 2,661, 0 killed.
    - Test tools: 1,391, 0 killed.
- **Over the limit but not killed:**
  - 98.9 % of successful scheduled invocations and 53.1 % of successful fetch invocations used more than 10 ms.
  - Busy minutes in the window, all without a kill:
    - 7 minutes with more than 150 fetch requests (1,811 requests, 0 killed);
    - 2 minutes with 10–30 s of CPU (529 invocations, 0 killed).
- **Per hour, last 168 h (GraphQL):**
  - The last hour with a kill is 12-17 22h (1 kill).
  - On 12-18, every hour had 0 kills.
- **When the kills happened:**
  - Before 8e0ca93: idle hours on 12-16 (cron traffic only, about 72 invocations an hour), 0–25 % killed.
  - Test-load hours:
    - 12-16 22h and 23h: 172 and 208 kills;
    - 12-17 03h and 04h: 74 and 651;
    - 12-17 08h and 09h (steps 3+4 measurement): 131 and 30;
    - 12-17 12h and 13h: 15 and 2.
  - Since 12-17 14h: 1 kill in 32 hours.
- **The split** (on since 12-18 05:02 UTC): 0 kills in the 603 job runs of the three 5-minute-family triggers in the window.

### 8.2 Start-up CPU and job work, separated

**Method.** Workers Logs do not say whether an invocation ran in a new isolate. Two read-only signals stand in for that:
1. **Same result, same work.** Each job logs its response, and `cronwork` groups runs by that response. Non-zero numbers are replaced, zeros are kept, so "did nothing" stays distinct from "did work". If runs with the same result still split into two CPU groups, the gap is not the job's work.
2. **Known cold starts.** A new Worker version always starts in new isolates, so the first invocations after each deploy are cold.

**Signal 1 — runs with the same result, last 24 h (ok runs, split at 150 ms):**

| Trigger, job | Runs with this result | Result in every run | Under 150 ms: runs, p50 | 150 ms or more: runs, p50 |
|---|---|---|---|---|
| every minute: copy-automation + webhooks | 1,439 of 1,440 | 0 automations; 0 webhooks due | 1,154, **24 ms** | 285, **375 ms** |
| `*/5`: price-alerts (split runs) | 202 | 0 alerts checked, 0 fired | 64, **14 ms** | 138, **265 ms** |
| minutes 1,6,…: monitor | 202 | the same checks, all ok | 75, **37 ms** | 127, **382 ms** |
| minutes 2,7,…: curves | 202 | 0 trades synced, no migrations | 55, **45 ms** | 147, **402 ms** |

The every-minute histogram has a clear gap: 1,148 runs under 75 ms, 10 runs between 75 and 250 ms, and 282 runs at 250 ms or more.

**Signal 2 — known cold starts (9 deploys in the window):**
- **First fetch of a new version on the fast path** (`/api/health`, which does not load Next.js): 1–2 ms, on the 8 versions that have the fast path. Loading the Worker's code (global scope) is therefore **not** counted in an invocation's CPU. Wrangler reports that load as start-up time at upload (16–66 ms).
- **First run of each job trigger after each deploy:** 32 of 34 runs cost **215–948 ms**. The other 2 were empty slot runs (0 ms) while the split was off. The same jobs cost 14–45 ms (p50) when warm.
- **First `/api/status` of a new version** (first request into Next.js): 258–602 ms.

**What this shows:**
- **The high group is a start-up cost.** It is the first use of the app inside an isolate: the OpenNext/Next.js runtime, the route's code and the Prisma client. It is paid once per isolate, and per route the first time an isolate serves it.
- **The jobs' own work is small:** 14–45 ms (p50, warm), all of it doing nothing in this window.
- **How often a job meets a cold isolate:** the every-minute trigger 20 % of runs; the 5-minute-family triggers 61–72 %.
- **Share of each trigger's CPU spent in cold runs:** every minute 79 %, `*/5` 97 %, monitor 95 %, curves 96 %.
- **Across all traffic:** invocations above 100 ms are 19.7 % of all invocations and use **82.6 % of all CPU**.
- **Scheduled jobs use 70 % of all Worker CPU:** 364,000 of 522,000 ms a day.
- **This replaces the inference in §7:** the claim that "most of each run's CPU is that start-up cost" is now measured.

### 8.3 Cause: code, scheduled jobs or plan?

**Confirmed root cause.** Error 1102 happens when an isolate keeps going over the Free plan's 10 ms CPU limit. Cloudflare tolerates "infrequent" overruns per isolate and stops invocations once overruns are consistent (§1.1). This app goes over the limit on almost every dynamic invocation:
- a cold start costs 215–950 ms;
- warm work costs 8–45 ms.

So whether a request is killed depends on how steadily an isolate runs over. Until now that happened through:
1. the every-minute job, which cost about 150 ms in every run until 8e0ca93;
2. sustained traffic from one test client.

| Candidate | Finding |
|---|---|
| **Cloudflare plan limit** (external) | The deciding constraint. The app's warm floor and its cold start are both above 10 ms. The tolerance is undocumented. |
| **Application code** | One real defect contributed and is fixed: a Prisma client built per request (8e0ca93) put the every-minute job at about 150 ms in every run, and 0–25 % of invocations in idle hours were killed on 12-16. The rest is the structural cost of Next.js plus Prisma on Workers, not a defect in a particular line. |
| **Scheduled jobs** | The steadiest CPU user (70 %), but 79–97 % of their CPU is start-up, not job work. 0 kills of the every-minute job in the window, and 0 kills since the split. |
| **Test load** | Since 12-16 23h, every user-request kill came in hours of sustained test traffic (§1.2 g). No such load has run since 12-17 13h, under the rule against load tests on production. |

### 8.4 Smallest safe fix: decision and evidence

**No application code change.**

The live code has nothing left to fix: 0 user-request kills in 32 h and 0 cron kills since the split. The code options in §3 were checked against today's data:

| Option | Effect on CPU | Effect on 1102 now | Decision |
|---|---|---|---|
| 4: start-up warm-up (Next.js loaded in global scope) | The mechanism is confirmed: global scope is not counted (§8.2). It would remove most of the 82.6 % of CPU spent in cold invocations. | It was live during the 12-17 08–09h test load and kills went on: 131 and 30. Rolled back once; start-up time rose to 275 ms (limit 1 s). | Not now: medium risk, and no shown effect on kills under load. |
| 3: skip empty every-minute runs before Next.js | About 30 % of all CPU (1,439 of 1,440 runs had nothing to do) | None now: that job has had 0 kills for about 46 h. It touches the copy-trading path. | No |
| Revert the split | Saves about 86,000 CPU-ms a day (not billed on Free) | Three jobs share one invocation again. The only cron kill in the window was such a run. | Keep the split on. This is the recommendation for the 12-19 04:41 check (F-4). |
| Workers Paid ($5 a month) | None | Removes the limit: the largest invocation in 24 h used 1,083 ms, against 30 s. | Owner decision only. Not purchased. |

**The smallest safe fix is what is already live, plus process:**
- the shared Prisma client (8e0ca93);
- the cron split (16067ef);
- the `/api/health` fast path (7db3c72);
- no load tests against production;
- the daily guard-rail check (§6).

**Expected impact:** at the current traffic the kill rate stays near zero. Measured: 0.016 % of all invocations in 24 h, and 0 % for users.

### 8.5 External limitation (documented)

**On the Workers Free plan this application cannot stay under 10 ms of CPU per invocation.**
- A cold start costs 215–950 ms and a warm dynamic request 8–45 ms. This is the cost of the framework (Next.js through OpenNext, plus Prisma), and no small code change removes it.
- Whether an invocation over the limit is killed is decided by Cloudflare's undocumented per-isolate tolerance.
- At today's traffic Cloudflare tolerates the overruns: 0 user kills in 32 h.
- Under sustained load (many simultaneous users, or automated traffic) kills are expected to come back, as measured on 12-16 and 12-17.
- The limit itself goes away only on the Paid plan.

### 8.6 Remaining risks

- **Sustained multi-user load on the current code is not measured.** Load tests on production are not allowed. A test on a separate preview Worker would need the owner's approval, because it shares the account and its daily request limit.
- **Cloudflare's tolerance is undocumented** and can change without notice.
- **The split's benefit is not proven statistically.** 0 kills in 603 runs, against about 2 expected at the 12-17 rate of the merged run. The chance of 0 by luck is about 11 %.
- **Each deploy starts new isolates everywhere.** The first run of every job trigger after a deploy costs 215–948 ms, so the minutes after a deploy carry more risk.
- **A user who lands on a cold isolate pays about 300 ms of CPU.** That is tolerated today; heavier pages would raise it.

### 8.7 Owner decision needed

No deploy is needed either way, so the 7-day count is not restarted.

**A. Accept BUG-002 as a documented external limitation** for the small Devnet test group:
- Free plan, guard rails and the daily check (§6).
- This confirms the owner's decision of 12-18 (§6), now that the root cause is known.
- BUG-002 is then recorded as "Accepted limitation (Free plan)" instead of an open code defect.
- The release criterion is unchanged: FINAL_COMPLETION_PLAN §7 criterion 1 must hold for 7 days, or the Paid plan.
- A public beta or Mainnet still needs the Paid plan (§5).

**B. Move to Workers Paid** ($5 a month at the current volume):
- This removes error 1102 at the current code and volume.
- Only the owner can do this, in the Cloudflare dashboard.

---

## Status after this report

- **BUG-002: root cause confirmed (§8); external limitation documented (§8.5); awaiting the owner's choice (§8.7).**
  - Cause: the app goes over the Free plan's 10 ms on almost every dynamic invocation. Cold start 215–950 ms; warm
    8–45 ms; the jobs' own work only 14–45 ms. Cloudflare stops invocations once overruns are sustained.
  - Now: 1 kill in 6,272 invocations in the last 24 h (a merged cron run before the split). 0 user-request kills in
    32 h. 0 cron kills since the split.
  - No application code change: none of the code options would remove the limit, and the live code has no active
    defect left.
  - The platform is not declared free of error 1102.
- **BUG-005: VERIFIED**, accepted by the owner on 2026-12-17. Production evidence is in BUG_REGISTER.

**Now measured (were unverified):**
- per-job CPU over a full day (§8.2);
- the split: 0 kills since it was switched on, consistent with fewer kills but not statistically proven (§8.6);
- the every-minute job: still 0 kills (§8.1).

**What remains unverified:**
- behaviour of the current code under sustained multi-user load;
- Cloudflare's exact enforcement algorithm.
