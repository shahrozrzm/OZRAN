# Performance baseline — engineering audit (2026-12-17)

All production figures were measured on 2026-12-17 on the live Worker
(https://ozran.nova-eb45ca.workers.dev, Workers Free plan) from Cloudflare tail events.
- **CPU** is `cpuTime` per request, which is what error 1102 is about.
- **Latency (wall time)** includes network and database waits, and is not CPU.

Full protocol and raw runs: [BUG_TRACKER.md](BUG_TRACKER.md), section BUG-002.
No new production load was generated for this document.

## Production CPU per request (ms), same protocol on each version

| Route | f75e718 (live code today) | steps 3+4 (`07cd8ea7`, rolled back) | after rollback (f75e718 code) |
|---|---|---|---|
| First `/api/me` in a fresh isolate | 173, 158 | 3–12 | — |
| `/api/me` p50 / p90 / max | 7 / 149 / 320 | 5 / 11 / 26 | p90 37 / max 235 |
| Curve API p50 / p90 / max | 28 / 360 / 540 | 22 / 89 / 155 | — |
| Curve list API p50 / p90 / max | 29 / 245 / 320 | 17 / 42 / 140 | — |
| `/api/projects` p50 / p90 / max | 15 / 36 / 502 | 13 / 64 / 94 | — |
| Curve page p50 / max | 82 / 687 | 5 / 228 | p50 44 |
| Token page p50 / max | 63 / 486 | 5 / 9 | p50 46 |
| Worker startup time | 16–24 ms | 275 ms (limit 1 s) | 24 ms |

Steps 1–2 (live since build 99ba662):
- static pages: about 0–1 ms CPU;
- `/api/health` p50: 16 → 8 ms.

## Error rates seen

| Window | Tail `exceededCpu` (1102) | 1102 seen by client | 5xx other than 1102 |
|---|---|---|---|
| f75e718, two quiet windows | 0 of 400 | 0 of 182 (`mix2`) | 0 |
| steps 3+4 | 18 of 743 | 4 of 174 (`mix2`) | 0 |
| after rollback, first check | — | 0 of 172 (`mix2`) | 0 |
| after rollback, ~6 min later | 2 recorded by tail | 7 within one minute | 0 |

**Reading.** The Free plan's 10 ms CPU limit is enforced in bursts after sustained load:
- requests at 10–26 ms CPU were killed;
- many requests far above 10 ms passed.

Version comparisons taken minutes apart are therefore not conclusive (see ROOT_CAUSE_ANALYSIS, BUG-002). The tail can also miss killed requests.

## Changes in this audit and their expected CPU effect (not measured in production)

| Change | Effect |
|---|---|
| BUG-008 per-request in-flight map | One `getCloudflareContext()` read and a `WeakMap` lookup per cache call. Requests in the same isolate no longer share an upstream call that is in flight, so two simultaneous cold requests for the same key both call the upstream. Finished values are still shared. |
| BUG-010 RESTRICTED check | Reads the session already loaded; no extra query. |
| BUG-014 order change | Same queries, different order. |
| BUG-011 / BUG-016 | Error paths only. |
| BUG-005 | The monitor job (scheduled, every 5 minutes; not a user request) runs one more query when there is nothing to recover. With work: at most 5 creations per run, each one RPC lookup plus the existing on-chain verification. Not measured on Workers. |
| BUG-015 / BUG-017 / BUG-018 | One receipt lookup on the confirm path; an in-memory merge in the Transaction Center. |

## Build and test timings (this container, local)

| Step | Result |
|---|---|
| `next build` | Compiled in 79 s, TypeScript 16.9 s, 560 static pages in 13.8 s, 0 warnings |
| `vitest run` | 123 files, 19.5 s (after BUG-005/015/017/018: 127 files, 22.8 s) |
| Playwright (Chromium desktop + mobile, production build) | 226 tests, 2.6 min |
| `cargo test --workspace --release` | 8 min 03 s to build (fat LTO), tests seconds |
| Local database backup → restore test → encrypt → decrypt check | 2 s (1.1 MB dump, 64 tables, 13 343 rows) |

## Not measured

- CPU of the BUG-005 recovery inside the monitor job: the tail summary does not break cron CPU out per step.
  After the deploy (d95e9cb), all cron runs in two tails were ok, and CPU per route was close to the old build
  (`/api/me` p50 6–7 ms, p90 187–198 ms; before 7 / 149 ms). Comparisons minutes apart are not reliable (BUG-002).
- Browser performance (LCP, CLS, INP) in this audit; last measured in the earlier QA rounds (`docs/PERFORMANCE_REPORT.md`).
- Database query plans under production volume.
