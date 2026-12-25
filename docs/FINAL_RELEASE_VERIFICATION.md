# Final stability and release verification

**Newer: [FINAL_STABILIZATION_REPORT.md](FINAL_STABILIZATION_REPORT.md).** This page shows the state on the evening of 2026-12-24. Since 2026-12-25 00:29 UTC a newer release, `0c4dd2b`, is live and the seven days run to 2027-01-01 00:29 UTC.

Measured on 2026-12-24, 09:11 to 09:36 UTC. Nothing was deployed and no production setting, key or data was changed.
**Later the same day, 09:43 UTC:** the owner approved the corrected monitor (BUG-028); it is on the live branch as `97fe699`.
No deploy started, the site stayed `f81eb8e`, and the first run passed ([run 51558322563](https://github.com/shahrozrzm/OZRAN/actions/runs/51558322563)).
The three release decisions are in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md).

**Labels:** LIVE = in the running release. TESTED = checked by us, with the evidence named. NOT TESTED = no evidence.
IN DEVELOPMENT = on a branch, not live. BLOCKED = waits for a decision or a third party. MAINNET DISABLED = switched off.
Nobody outside the project has verified anything.

## 1. Version

| | |
|---|---|
| Live build | `d277ac31cdc4`, Cloudflare version `32648f09`, since 2026-12-24 17:32 UTC ([deploy run 51634082540](https://github.com/shahrozrzm/OZRAN/actions/runs/51634082540), approved by the owner; no database migration) |
| Newest commit on the live branch `claude/ozran-build` | `d277ac3`, deployed 2026-12-24 17:32 UTC |
| Branch of the live release | `claude/next-release`, `d277ac3`. Later commits on it are documents only |
| Mainnet | MAINNET DISABLED (`/api/health`, deploy log) |
| 7-day observation | Started again with this deploy. Earliest finish **2026-12-31 17:32 UTC** |

## 2. Deployed and not deployed

| Change | Commit | State |
|---|---|---|
| Phantom sign-in on iPhone (BUG-025), English links behind the service worker (BUG-024) | `22f6c85` | LIVE, TESTED on the owner's iPhone |
| Order of the error code in Persian and Arabic; WebKit test | `9f00fcb`, `f81eb8e` | LIVE, TESTED |
| Telegram messages from the uptime monitor | `6d15297` | LIVE on GitHub. One weakness found and corrected: BUG-028 |
| Telegram secrets for the site's own alerts | - | Set on the Worker by the deploy of 2026-12-24 17:32 UTC. A message from the site itself is NOT TESTED |
| Recovery when a page's files fail to download (BUG-026) | `f5cba95` | DEPLOYED 2026-12-24 17:32 UTC, TESTED in three browsers |
| Report-only security header for Chromium only (BUG-027) | `f5cba95` | DEPLOYED 2026-12-24 17:32 UTC, TESTED locally. Its effect on a real iPhone is NOT TESTED |
| Pages of an earlier release are no longer shown after a deploy (BUG-029) | on the branch | DEPLOYED 2026-12-24 17:32 UTC, TESTED locally |
| Alert message is tried again (BUG-028) | `97fe699` | LIVE on GitHub, TESTED with real messages |

## 3. Telegram

| Question | Result | Evidence |
|---|---|---|
| Secrets set | Yes, both; their values were not seen | Masked in the logs |
| Test message | **Received: confirmed by the owner on 2026-12-24.** The owner saw the bot's message "half an hour ago" at 09:52 UTC; the last messages were sent at 09:21:59 and 09:22:03. A few minutes earlier the owner had not noticed them. Alerts of the GitHub monitor are operational, within the limits below | [run 51554392095](https://github.com/shahrozrzm/OZRAN/actions/runs/51554392095) |
| Failure message, first version (`6d15297`) | **1 of 2 was lost.** The connection failed once and the script does not try again | [run 51553291653](https://github.com/shahrozrzm/OZRAN/actions/runs/51553291653), [run 51553865388](https://github.com/shahrozrzm/OZRAN/actions/runs/51553865388) |
| Failure message, corrected version | Sent (one run) | [run 51554392095](https://github.com/shahrozrzm/OZRAN/actions/runs/51554392095) |
| Recovery message | Sent in both runs that tried it | The first and last run above |
| No message while all is well | Correct | First run above |
| Token in logs | Not shown. The script never prints an error's text, because the address holds the token | The logs; unit tests |
| Failures that go unnoticed | First version: a lost message left only a failed GitHub run, and a lost recovery message left nothing. LIVE now: three attempts, then the run fails | `scripts/uptime-check.mjs` |

The failures were simulated from the temporary branch `claude/telegram-alert-test` (never merge it; it can be deleted), with an address where nothing answers; the site was
not touched. The cause of the lost message is a network error of unknown kind: 12 of 12 later attempts connected.

**Limits that remain**

- GitHub starts the monitor 3 to 4 times a day, not every 15 minutes (BUG-020). A message can be hours late.
- A failed nightly backup opens a GitHub issue. It sends no Telegram message.
- If GitHub stops the schedule itself, nobody is told.

## 4. Phantom and phones (BUG-025)

| Check | Result |
|---|---|
| iPhone Safari: connect, switch to the app and back | TESTED on a real iPhone, 05:52:01 UTC |
| Message signature | TESTED: 05:52:08 Phantom answered without an error code; 05:52:10 the server accepted it (200) |
| The same steps on the release before | Failed twice with -32603 (03:35 and 03:36 UTC). This supports the fix |
| Session after sign-in | TESTED for the next pages of the same visit. **NOT TESTED** after closing Safari or restarting the phone |
| Refusal in Phantom, expired link, second way in, "open inside Phantom" | TESTED only with a simulated Phantom |
| Desktop | One real desktop Chrome signed in on this release at 09:10 UTC (signature accepted). The log does not say which wallet it was. Phantom on desktop is TESTED only with a simulated wallet |
| Android, Solflare, hardware wallets | NOT TESTED |

**Status: fixed for one iPhone and one successful sign-in.** That is good evidence for the cause, not proof for every phone.
The manual steps are in [MANUAL_VERIFICATION.md](MANUAL_VERIFICATION.md), "Phantom, step by step".

## 5. Infrastructure

| Topic | Measured | Meaning |
|---|---|---|
| Error 1102 (BUG-002), last 10 h | 523 browser requests, 70 from tools, 960 scheduled jobs: **0 stopped** ([run](https://github.com/shahrozrzm/OZRAN/actions/runs/51554468841)) | Good at very low traffic: 3 visitors |
| Error 1102, last 24 h | Browsers 0 of 1,181; our own tools 77 of 820, all from one two-browser check on an earlier release; jobs 43 of 2,304, on earlier releases ([run](https://github.com/shahrozrzm/OZRAN/actions/runs/51552784875)) | **Not solved.** The Free plan's limit is unchanged |
| Worker CPU | In a live sample of 51 events: middle value 16 ms, highest 361 ms; 33 were above the plan's 10 ms and none was stopped ([run](https://github.com/shahrozrzm/OZRAN/actions/runs/51554704187)) | The site depends on Cloudflare's tolerance for short peaks |
| Database (BUG-022) | Works since 2026-12-23 about 21:18 UTC. Compute size 0.25 CU (owner's console). The site uses that same project (host checked) | **Hours used: not known.** Only the Neon console shows them |
| Connection | 0 server errors on any API route other than market data between 00:43 and 09:25 UTC; the readiness check answered in 33 ms | Good; a short period |
| Migrations | 30 in the code. The newest five checked in production: all applied | TESTED, read only |
| Backup | First scheduled run on the new database: 68 tables, 750 rows, restored in a scratch database and equal to the source ([run](https://github.com/shahrozrzm/OZRAN/actions/runs/51549284651)) | TESTED |
| Market data (BUG-019) | Since 04:41 UTC, 5 of 47 market requests answered 502, all from browsers between 09:21 and 09:23 UTC: list 2 of 30, chart 1 of 3, trades 2 of 2 ([run](https://github.com/shahrozrzm/OZRAN/actions/runs/51555439201)) | **Worse than recorded before.** The free market data services refuse quick repeated requests. BLOCKED: needs a bigger allowance or another source |

## 6. Security

| Topic | Result |
|---|---|
| Administrator routes | All routes in the code check the permission. Live, 16 without a sign-in: 15 answered 401, one that does not accept reads 405 |
| Request from a foreign site | Refused (403), live |
| Protective headers | Present, live |
| Administrator access of the owner | LIVE, confirmed 2026-12-24 09:40 UTC: the site recognised the administrator ([run 51558858067](https://github.com/shahrozrzm/OZRAN/actions/runs/51558858067)). Four earlier visits that day were not recognised, probably another wallet |
| Authenticator app | **Switched on 2026-12-24 09:42:08 UTC**: the code was accepted (200), and the owner confirms it. Whether the recovery codes are kept on paper is not known |
| Protection of the live branch | **None.** Any push to it deploys, unless the commit says `[skip ci]` |
| Rate limits | In the code for sign-in, uploads, RPC, market data and other costly routes. Many routes for a signed-in user's own data have no limit of their own, and there are no Cloudflare rules (M-6). No load test was run on the live site |
| Secrets | Scan of the tracked files passed; no key files are tracked ([run](https://github.com/shahrozrzm/OZRAN/actions/runs/51553299979)) |
| Packages | 0 critical, 0 high, 5 moderate. Rust advisories: none that is not reviewed |
| Upgrade authority | Both Devnet programs: one single key (read from the chain). Neither program exists on Mainnet |
| External audit | None. The package for an auditor is ready ([AUDIT_PACKAGE.md](AUDIT_PACKAGE.md)). BLOCKED |

## 7. Tests run on 2026-12-24

| Test | Result | Code |
|---|---|---|
| Unit and database tests | 882 passed, 1 skipped, 0 failed | Next release with every fix above and BUG-031 to BUG-035 |
| Page cache rule (BUG-029) | 63 of 63 service worker and phone layout tests passed; page headers correct | The real Cloudflare Worker build, run locally |
| Chromium, 374 browser tests | 373 passed; 1 failed because the test looked too early (`page-weight.spec.ts`), corrected, then passed 8 of 8 times | The same code, production build |
| Firefox | 331 passed, 6 skipped, none on a second try | `6257d2e` ([run](https://github.com/shahrozrzm/OZRAN/actions/runs/51616951811), second attempt: the first could not download its test database) |
| WebKit | 362 passed, 12 skipped, none on a second try | The same run |
| The live commit | Firefox 322 passed, WebKit 353 passed. Chromium: 365 passed on our own computer at 04:15 UTC, before the last test-only change | `f81eb8e` ([run](https://github.com/shahrozrzm/OZRAN/actions/runs/51512186929)) |
| Types, lint, 4,956 texts in 7 languages | Clean | Next release |

- One full unit run failed first: 84 tests, because the test computer's own database was off. With it on, all passed.
- An earlier WebKit run failed one new test. The test expected one of two correct error pages; it was corrected.
- One WebKit test (the number on the notification bell) passed only on its second try in that earlier run. Cause not proven; it passed 45 of 45
  times when repeated, and the search found BUG-030.
- The Rust program tests were not run again: the programs have not changed since 2026-12-16.

## 8. Open problems

| ID | Severity | Problem | State |
|---|---|---|---|
| BUG-002 | P1 for a public launch | Hosting limit, error 1102 | Free plan with a daily check. BLOCKED: owner's decision |
| BUG-022 | P1 until measured | The free database allowance can run out again | Fix LIVE; the hours used are not known |
| BUG-019 | P2 | Market data refused at times | BLOCKED: provider's limit |
| BUG-029 | P2 | After a deploy, the first page a returning Chrome visitor opens can come from the release before and stay without style and buttons; loading it again helps | Found today in the live logs. DEPLOYED 2026-12-24 17:32 UTC |
| BUG-031, 032 | P2 | A failed refresh took a working page away; some buttons failed without a word | Bug hunt of 2026-12-24, see BUG_TRACKER.md. DEPLOYED 2026-12-24 17:32 UTC |
| BUG-033, 035 | P3, P4 | 500 for unreadable or simultaneous requests; two English words in every language | The same |
| BUG-034 | P4 | Simultaneous requests can pass a count limit by a few | OPEN, harmless |
| BUG-030 | P2 | One lost request makes a signed-in person look signed out until the page is loaded again | Found later on 2026-12-24. DEPLOYED 2026-12-24 17:32 UTC |
| BUG-026 | P2 | "Try again" does not recover on a weak connection | DEPLOYED 2026-12-24 17:32 UTC |
| BUG-020 | P3 | GitHub starts scheduled jobs late | External |
| BUG-027 | P3 | Safari sends many security reports | DEPLOYED 2026-12-24 17:32 UTC |
| H-2, H-3, H-4 | Mainnet blockers | One hot administrator wallet; one upgrade key; no audit | BLOCKED |

No open P0. No P1 that calls for an emergency deploy during the 7 days.

## 9. What only the owner can do

1. Done 2026-12-24: Telegram messages seen.
2. Done 2026-12-24: administrator sign-in and authenticator app. Keep the recovery codes on paper.
3. Read the number at Neon → project → Overview → Usage → Compute, today and again after 24 hours.
4. Follow "Phantom, step by step" in [MANUAL_VERIFICATION.md](MANUAL_VERIFICATION.md).
5. Decide on branch protection, the hosting plan and the market data source.
