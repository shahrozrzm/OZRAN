# Release candidate report

Measured on 2026-12-23, 23:00 to 23:20 UTC. Release: commit `cfd40fb`, live since 23:07 UTC. Solana Devnet only; Mainnet is off.

**Update, 2026-12-24:** the live release is now `f81eb8e`, since 04:57 UTC (BUG-024 and BUG-025, approved by the owner).
The measurements below are from `cfd40fb` unless a line says otherwise. **Newer: `FINAL_RELEASE_VERIFICATION.md` and
`PRODUCTION_READINESS.md`.**

It covers six topics only: the live version, error 1102, the database, phone testing, security, and documents that disagree
with reality. Where an older document says something else about these topics, this one is current.

## Verdict

| Use | Verdict | Why |
|---|---|---|
| Small invited Devnet test group | **Nearly ready.** Four checks are missing | Real phone and wallet, database usage, the first nightly backup, 7 days without a fault |
| Public launch | **Not ready** | Free hosting fails under a small burst; no alert reaches a person; market data is refused at times |
| Mainnet | **No** | No external audit; one key controls program upgrades; no final tokenomics |

**Owner decision, 2026-12-24:** this release is for the invited Devnet test group only. Nothing is deployed until the 7-day
count ends (now 2026-12-31 04:57 UTC, restarted by the `f81eb8e` deploy). An urgent fix (P0 or P1) still needs its own approval and restarts the count.

"Tested" below means by us. Nobody outside the project has verified anything.

## 1. The live version

| Check | Result | Evidence |
|---|---|---|
| Build | `cfd40fba4301`, the commit the owner approved | `/api/health` |
| Deploy, its test gate and live smoke test | Passed. No database migration was pending | [run 51458730390](https://github.com/shahrozrzm/OZRAN/actions/runs/51458730390) |
| Mainnet, Mainnet launchpad | Both off | Deploy log, `/api/health` |
| Status page | All 8 checks operational, 23:14 UTC | `/api/status` |
| Tests on this commit | 860 unit and database, 360 Chromium, 317 Firefox and 348 WebKit tests passed; 0 failed | Local run; [run 51455199964](https://github.com/shahrozrzm/OZRAN/actions/runs/51455199964) |
| Requests to the server for four pages | 28, down from 74 on the release before | One phone-size visit each time |

**Problems seen on the live site**

| ID | Severity | Problem | State |
|---|---|---|---|
| BUG-019 | P2 for a public launch | The market list sometimes answers 502. In about two hours, 6 of 97 market requests did, 1 of 44 from browsers. Every one had already been retried. The known cause is the request limit of Jupiter's free access | Known. Not fixable in our code alone |
| BUG-024 (new) | P3 | An English link (`/en/...`) opens in the visitor's earlier language if they used the site in another language before. It happens only while the site's service worker is active; with it blocked, the link works. The language menu was not tested here | Reproduced. **Fixed** and deployed in `f81eb8e` |

## 2. Error 1102

Cloudflare's free plan allows 10 ms of CPU per request and stops requests that go too far over it.

| Measured | Requests | Stopped |
|---|---|---|
| This release, first minutes after the deploy | 112 | **0** |
| Browsers, last 24 hours, one visitor | 747 | **0** |
| Release before (`50440c6`), all traffic | 1,083 | **77 (7.1 %)** |
| Scheduled jobs in 5-minute slots, 3 hours | 74 | 8, none since 21:37 UTC |

- All 77 came from our own check with two browsers at once. That is a very small load.
- **The error is not solved.** This release asks the server for far less, which lowers the risk. It was not tested under the
  same burst, so an improvement there is not proven.
- 112 requests are too few to judge this release. The daily check continues; the limit is 1 % of real browser requests.
- A public launch needs a paid plan or an accepted risk. The owner has declined a paid plan so far.

Sources: runs [51460396575](https://github.com/shahrozrzm/OZRAN/actions/runs/51460396575) and
[51460986099](https://github.com/shahrozrzm/OZRAN/actions/runs/51460986099).

## 3. Database

| Item | State | Evidence |
|---|---|---|
| Works | Yes, in the new Neon project since 2026-12-23 about 21:18 UTC | Status page |
| Migrations | All applied, including the three from 2026-12-23 | [run 51460253336](https://github.com/shahrozrzm/OZRAN/actions/runs/51460253336) |
| Last backup | 68 tables and 753 rows, restored and equal to the source | [run 51443428998](https://github.com/shahrozrzm/OZRAN/actions/runs/51443428998) |
| Nightly backup on the new database | **Succeeded 2026-12-24 08:50 UTC** ([run 51549284651](https://github.com/shahrozrzm/OZRAN/actions/runs/51549284651)). The run before it failed on 12-23 at 08:46 UTC, during the outage. [Issue 1](https://github.com/shahrozrzm/OZRAN/issues/1) is still open and can be closed | It usually starts hours after 02:17 UTC |
| Fix that lets the database sleep | Live. Most minute jobs now end almost at once. **The compute hours are not measured** | Only the Neon console shows them |
| Data from 12-21 08:51 to 12-22 about 02:45 UTC | Only in the old Neon project. **Do not delete it** | `DATABASE_SLEEP.md` section 5 |

The outage of 12-22 can come back if the free monthly allowance runs out again. The usage after 24 hours is the first real
proof either way.

## 4. Phone testing

| Test | Result |
|---|---|
| Live site at 360 px, 10 existing pages, one at a time | All opened. Nothing wider than the screen, no script error, no very small button. One market request got a 502 |
| Automated phone tests | 37 tests on a simulated Pixel 7 and the same 37 on a simulated iPhone 13: 0 failed. Some page-weight tests are skipped in WebKit |
| 17 pages in 7 languages at 360 px, local, on the previous release | 119 loads, nothing wider than the screen |
| Animations on the owner's phone | The owner called them smooth, on an earlier release |

**Passed on a real phone (2026-12-24 05:52 UTC):** the owner signed in with the Phantom app from iPhone Safari, on release
`f81eb8e`. Two attempts on the release before failed at the signature ([BUG-025](BUG_TRACKER.md), fixed).

**Not tested on a real phone:** Solflare, a purchase on Devnet, notifications and speed. A simulated phone cannot replace
these. The steps are V1 to V5, V10 and V13 in `MANUAL_VERIFICATION.md`.

## 5. Security

| Check | Result |
|---|---|
| 14 administrator addresses without a sign-in, live | None gave data: 12 answered 401, and 2 that do not accept reads answered 405 |
| Permission check in the code of every administrator route | Present in all; found by a text search, not a new line-by-line review |
| Write request from a foreign site, live | Refused (403) |
| Protective headers, live | HSTS, no framing, no type guessing, referrer and permission rules, content policy |
| Packages used in production | 0 critical, 0 high, 5 moderate, all through `@solana/web3.js` 1.x |
| Secret scan and Rust advisories | Passed on `50440c6`. This release changes no package: [run 51441820863](https://github.com/shahrozrzm/OZRAN/actions/runs/51441820863) |

**Open**

| Item | Needed before |
|---|---|
| Alerts. **Update 12-24:** the GitHub monitor sends Telegram messages (BUG-028 corrected the same day); the site itself after the next deploy. On 12-23: Telegram and the administrator e-mail addresses were empty in the deploy. Only GitHub's own messages remain, and its monitor runs a few times a day instead of every 15 minutes | Public launch |
| Authenticator app for administrators: built and live, no proof that it is switched on | Test group |
| The production branch is not protected on GitHub: any push to it deploys | Public launch |
| No Cloudflare rate rules (M-6) | Public launch |
| Content policy still allows inline scripts (M-5) | Can wait |
| External audit (H-4), Squads multisig for upgrades (H-3), hardware wallet for the administrator (H-2) | Mainnet |

## 6. Documents that disagreed with reality

Corrected on the branch `claude/rc-report`, which is not deployed:

| Document | It said | Reality |
|---|---|---|
| `MASTER_REPORT.md`, `IMPLEMENTATION_MATRIX.md`, `OZRAN_TOKEN_HUB.md` | Nothing is deployed | Live since 2026-12-23 |
| `MASTER_STATUS.md`, `PERFORMANCE_REPORT.md` | The lighter pages wait for approval | Live since 23:07 UTC |
| `REMAINING_ISSUES.md` | The curve fee fix is not deployed; 7 moderate advisories; the backup password is missing | Deployed; 5; set, and backups work |
| `BUG_TRACKER.md` | BUG-002's fix waits for approval; the list ends at BUG-004 | Code fixes are live, the plan's limit remains; the list goes to BUG-024 |
| `OPERATIONS.md` | The old Neon project is production | A new project since 2026-12-23 |
| `infrastructure/ARCHITECTURE.md`, `infrastructure/BACKUP_AND_RECOVERY.md` | Backups are blocked or failing | They work |
| `README.md` | Launchpad contributions are disabled | They work on Devnet and are off on Mainnet |

Still open:

- **Two sets of documents.** `PRODUCTION_READINESS.md`, `BUG_REGISTER.md` and `FINAL_COMPLETION_PLAN.md` exist only on
  `claude/stability-validation`, and still describe the database as down. They should move into the main set with the next
  approved deploy.
- Dated reports from 12-12 and before mention six languages. That was true then; there are seven now.

## What remains

**Before the test group**

| # | Task | Who | Effort |
|---|---|---|---|
| 1 | ~~Sign in on the live site from a real phone with a real wallet~~ Done 2026-12-24 (iPhone, Phantom) | Owner | Done |
| 2 | ~~Limit Neon to 0.25 CU~~ Done 2026-12-24; read the compute hours after 24 hours | Owner | Minutes |
| 3 | Switch on the authenticator app and store the recovery codes | Owner | Minutes |
| 4 | ~~See the first nightly backup succeed~~ Done 2026-12-24 08:50 UTC | Automatic | Done |
| 5 | 7 days without a deploy or a fault, until 2026-12-31 04:57 UTC | Automatic, checked daily | 7 days |

**Before a public launch**

1. Decide on the hosting plan (error 1102) and the database plan.
2. Alerts: deploy the site with the Telegram secrets. The corrected monitor is live.
3. Solve the market data limit, with a Jupiter key that allows more requests or another source.
4. Protect the production branch and add Cloudflare rate rules.
5. Own domain, legal review, native-speaker review of the languages, final tokenomics and a launch date.

**Before Mainnet:** external audit, Squads multisig, hardware wallet, small real-money tests after separate approval.

**Can wait:** BUG-026 and BUG-027 (fixed on `claude/next-release`, not deployed), the stricter content policy, the five moderate advisories.
