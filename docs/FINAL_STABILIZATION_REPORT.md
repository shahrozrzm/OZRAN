# Final stabilization report

2026-12-24, updated 2026-12-25. **Deployed with the owner's approval on 2026-12-25 at 00:29 UTC:** `0c4dd2b` (build `0c4dd2bd1573`),
last code commit `09e35e6`. Deploy run 51693079924 passed with its live check. No feature was added; tokenomics, keys, the production database and settings were not touched; no
blockchain transaction was made.

| Page | Content |
|---|---|
| [OPEN_ISSUES_REGISTER.md](OPEN_ISSUES_REGISTER.md) | Every issue: status, evidence, cause, fix, how to verify |
| [SECURITY_REMEDIATION_REPORT.md](SECURITY_REMEDIATION_REPORT.md) | Security checks and what is left |
| [PRODUCTION_MONITORING_REPORT.md](PRODUCTION_MONITORING_REPORT.md) | The seven days |
| [RELEASE_READINESS_MATRIX.md](RELEASE_READINESS_MATRIX.md) | GO or NO-GO for the three stages: **NO-GO for all three today** |

## 1. The ten priorities

| # | Point | Result today | Still missing |
|---|---|---|---|
| 1 | Cloudflare 1102 | 0 stopped of 4,190 runs and requests in 24 h, at low traffic. A second fault of the Worker was found and proven: BUG-036 | BUG-036 is live; its effect must be read from the logs. The Free plan's limit stays |
| 2 | Jupiter 502 | 10.7 % of market requests refused; the page says so and keeps old data | A provider key. No code change can lift the provider's limit |
| 3 | Neon, backups, recovery | Answers in 55 ms; backup and restore proven twice today; the backup no longer depends on one registry | Compute hours: only the owner sees them. Restoring **into production** was not rehearsed, on purpose |
| 4 | Phantom on a real iPhone | Sign-in works (one real case) | Approving a transaction: not tested |
| 5 | Solflare | New simulated tests pass | The real app: not tested |
| 6 | Uptime and Telegram | Monitor messages arrive | The site's own channel: set, not tested. Only 3 to 4 checks a day |
| 7 | Service worker, languages | BUG-024 and BUG-029 live; 4,957 texts, 0 problems | Reading by native speakers |
| 8 | Sign-in, administrators, API | 55 administrator handlers and 103 writing handlers checked: no gap found | Rate rule at the edge |
| 9 | Branch protection, CI | Deploy gate works; three test faults corrected | The branch rule needs the owner |
| 10 | Phones and browsers | 108 page and width pairs; one fault found and fixed: BUG-038 | Real Android |

## 2. Changes (live since 2026-12-25)

| Commit | Change | Risk |
|---|---|---|
| `f2d7705` | BUG-036: a separate read queue for each request | Uses a private field of Prisma 7.10.1; a test fails if an update moves it, and the code then falls back to the present behaviour |
| `4983d80` | BUG-037: backup image from two registries | Low; the changed file made a real backup |
| `d5ddb16` | BUG-038: two layout classes | Low |
| `6257d2e`, `c883fb7`, `09e35e6` | Tests only | None for visitors |

No database migration. Way back: `d277ac3`, with the owner's approval.

## 3. Tests

All on commit `09e35e6` unless a commit is named.

| Suite | Passed | Failed | Skipped | Where |
|---|---|---|---|---|
| Unit, API, integration and database (vitest, 158 files) | 887 | 0 | 1 | Local, real Postgres |
| Chromium desktop and Pixel 7 | 379 | 0 | 0 | Local, production build |
| Firefox | 335 | 0 | 6 | GitHub, run 51681410164 |
| WebKit and iPhone 13 size | 367 | 0 | 12 | GitHub, run 51681410164 |
| Real Cloudflare Worker build, Chromium (6 files) | 143 | 0 | 0 | Local; 6,312 answers logged, none 500 |
| Solana programs (`cargo test`), `f2d7705` | 92 | 0 | 0 | Local; no program file changed since |
| Types, lint | clean | 0 | - | Local |
| Translations | 4,957 texts, 7 languages | 0 | - | Local |
| Page and width check: 18 pages, 6 widths (320 to 1440 px) | 105 of 108 | 3 | - | Before the correction; the new test of 35 pages at 320 px passes since |
| npm and Rust scan, `e6298d3` | 0 critical, 0 high | - | - | GitHub, run 51673964971 |
| Backup, restore, decryption, `4983d80` | 778 of 778 rows | 0 | - | GitHub, run 51679947747 |

Failures on the way, all explained: Firefox run 51678486528 never started (registry refusal, BUG-037); one bell test in Chromium on
`d5ddb16` and two trust-signal tests on the Worker were faults of the tests, corrected in `09e35e6` and `c883fb7`.
The live commit `0c4dd2b` passed again after the deploy: Firefox and WebKit (367, 12 skipped), run 51693079937.
The skipped browser tests need a feature that browser does not have, or run in one browser only.

New regression tests: 4 for BUG-036, 1 for BUG-037, 1 (35 pages) for BUG-038, 3 for Solflare.

Not run: tests with a signed-in user on production (by rule), a load test on production (by rule), real wallet apps, screen readers.

## 4. The six questions

1. **Fixed and live:** the issues in section 3 of the register, each with the evidence it has, and since 2026-12-25 BUG-036, 037 and 038. BUG-036 is proven on the local Worker, not yet in live traffic.
2. **Still broken for visitors:** market data refused about one time in ten (BUG-019); limits passed by a few (BUG-034).
3. **Needs a person:** a transaction in Phantom on an iPhone, Solflare, Android, the site's Telegram test button, the database hours.
4. **Prevents a public release:** hosting limit, market data limit, unknown database hours, no load test, no edge limits, no domain
   and legal review.
5. **Prevents Mainnet:** no independent audit, one key over the programs, no hardware wallet, treasury choice in the program, no approved
   token numbers, no legal advice.
6. **Next:** seven quiet days, to 2027-01-01 00:29 UTC, with a daily check; meanwhile the owner's phone test, the database hours and the
   branch rule. No deploy in these days without the owner's explicit approval.
