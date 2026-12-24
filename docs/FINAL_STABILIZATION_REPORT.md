# Final stabilization report

2026-12-24. Live: `d277ac3` (build `d277ac31cdc4`). This work: branch `claude/final-stabilization`, last code commit `09e35e6`.
**Nothing was deployed.** No feature was added; tokenomics, keys, the production database and settings were not touched; no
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
| 1 | Cloudflare 1102 | 0 stopped of 4,190 runs and requests in 24 h, at low traffic. A second fault of the Worker was found and proven: BUG-036 | Deploy of BUG-036. The Free plan's limit stays |
| 2 | Jupiter 502 | 10.7 % of market requests refused; the page says so and keeps old data | A provider key. No code change can lift the provider's limit |
| 3 | Neon, backups, recovery | Answers in 55 ms; backup and restore proven twice today; the backup no longer depends on one registry (branch) | Compute hours: only the owner sees them. Restoring **into production** was not rehearsed, on purpose |
| 4 | Phantom on a real iPhone | Sign-in works (one real case) | Approving a transaction: not tested |
| 5 | Solflare | New simulated tests pass | The real app: not tested |
| 6 | Uptime and Telegram | Monitor messages arrive | The site's own channel: set, not tested. Only 3 to 4 checks a day |
| 7 | Service worker, languages | BUG-024 and BUG-029 live; 4,957 texts, 0 problems | Reading by native speakers |
| 8 | Sign-in, administrators, API | 55 administrator handlers and 103 writing handlers checked: no gap found | Rate rule at the edge |
| 9 | Branch protection, CI | Deploy gate works; three test faults corrected | The branch rule needs the owner |
| 10 | Phones and browsers | 108 page and width pairs; one fault found and fixed: BUG-038 | Deploy; real Android |

## 2. Changes on the branch (not live)

| Commit | Change | Risk |
|---|---|---|
| `f2d7705` | BUG-036: a separate read queue for each request | Uses a private field of Prisma 7.10.1; a test fails if an update moves it, and the code then falls back to the present behaviour |
| `4983d80` | BUG-037: backup image from two registries | Low; the changed file made a real backup |
| `d5ddb16` | BUG-038: two layout classes | Low |
| `6257d2e`, `c883fb7`, `09e35e6` | Tests only | None for visitors |

No database migration. Way back after a deploy: `d277ac3`.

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
The skipped browser tests need a feature that browser does not have, or run in one browser only.

New regression tests: 4 for BUG-036, 1 for BUG-037, 1 (35 pages) for BUG-038, 3 for Solflare.

Not run: tests with a signed-in user on production (by rule), a load test on production (by rule), real wallet apps, screen readers.

## 4. The six questions

1. **Fixed and live:** the issues in section 3 of the register, each with the evidence it has. Fixed but **not live**: BUG-036, 037, 038.
2. **Still broken for visitors:** groups of signed-in requests that fail at times (BUG-036); market data refused about one time in ten
   (BUG-019); small layout overflow on very narrow phones (BUG-038); limits passed by a few (BUG-034).
3. **Needs a person:** a transaction in Phantom on an iPhone, Solflare, Android, the site's Telegram test button, the database hours.
4. **Prevents a public release:** hosting limit, market data limit, unknown database hours, no load test, no edge limits, no domain
   and legal review.
5. **Prevents Mainnet:** no independent audit, one key over the programs, no hardware wallet, treasury choice in the program, no approved
   token numbers, no legal advice.
6. **Next:** the owner decides whether the branch is deployed now. The seven days are only hours old, so a new start costs little today
   and a week later on. BUG-036 is P2, not P0 or P1, so this is an exception to the rule of the observation and only the owner can make it.
