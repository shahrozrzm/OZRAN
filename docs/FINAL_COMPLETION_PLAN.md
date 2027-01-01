# Final completion plan — from audit loop to a stable release (2026-12-18)

Asked by the owner: stop the cycle of new audits and fixes, list what is really left, and define when the project is
finished. This plan is built **only from existing records**. No new audit was run for it. The only checks made were:
- reading two old, unresolved notes in the code (§1.3);
- counting one flaky test in the last 14 CI runs (§1.2).

Nothing was deployed, bought, switched on or changed for this plan.

**State at the time of writing:**
- live build `ab59d7b68f70`, Cloudflare version `ffae3d18`, Solana Devnet only, `mainnetEnabled: false`;
- classification in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md): **INTERNAL TESTING ONLY**.

## 0. The target

| Target | In scope now? | Why |
|---|---|---|
| **Stable Devnet Beta 1.0**: the live site on Devnet, for a small invited test group, without real money | **Yes. This plan ends here.** | Every remaining blocker can be cleared without a purchase, Mainnet or a financial change |
| Public production on Mainnet | **No, a separate later phase (§8)** | Needs an external audit, a multisig, owner decisions on funds and allocations. All are forbidden or not decided now |

The site is "finished" when every criterion in §7 is met. After that, only P0 and P1 fixes go in until the owner opens
the Mainnet phase.

## 1. Open items

### 1.1 Bugs still open

| ID | Sev. | What | State | Blocks the release? |
|---|---|---|---|---|
| BUG-002 | P1 | Cloudflare error 1102 (Free-plan CPU limit) | Root cause confirmed and external limitation documented (BUG002_FINAL_REPORT §8, 2026-12-18). 0 real-visitor kills in 32 h, 0 cron kills since the split. Free plan with guard rails (owner decision). Daily check | **Yes**, until §7 criterion 1 holds for 7 days (or the owner moves to the Paid plan) |
| BUG-008 | P2 | One killed market request could turn into 500s for others | Fixed and deployed. Not seen in production since; checking it there would need a load test, which is forbidden | No. Stays open as a known limitation (owner decision 12-18: no owner action needed) |
| BUG-019 | P4 | A second identical market request is often rate-limited by the provider (502) | Partly fixed: trial failures 9/72 → 3/96; real traffic since the retry deploy: 0 × 502 in 146 market requests (low volume). A failed search showed "No results": display fix **deployed** 12-19 (`03a8fbf`, see "Release deploy of `release-rc1`" at the end). The Mainnet-only token picker follow-up is fixed on `token-picker-errors` (691f9a8), not merged | No. The remaining cause is Jupiter's rate limit (external) |
| BUG-020 | P3 | GitHub starts scheduled workflows hours late (uptime monitor, nightly backup) | Cause confirmed: GitHub's scheduler creates the events late and drops most (BUG_REGISTER). No user-facing impact: user jobs run on Cloudflare Cron Triggers, on time. Guard test deployed 12-19 (`6c255d2`). The daily check is started by hand, so it does not depend on it | No for the beta. An external uptime monitor is an owner choice (free tiers exist; no purchase needed) |
| TEST-1 | Test | Flaky browser tests (the gate must show 0 flaky) | Firefox `app.spec.ts:40` "project draft lifecycle": cause found, test fixed (`f8e1496`), deployed; 0 flaky since. WebKit `neon-fx.spec.ts:321` "keep moving … after a reload": 1 flaky on the `4b7be67` production run; cause confirmed in the test (it assumed a reloaded page starts at the top) | **No longer.** WebKit test fix deployed 12-19 (`34fad40`, release `03a8fbf`). The release commit's own matrix: Firefox 261 passed and WebKit 285 passed, **0 flaky** (criterion 4 met for this release) |

### 1.2 Closed with evidence: do not reopen without new evidence

| ID | Closed how |
|---|---|
| BUG-001, 003, 004, 006, 007, 010, 011, 013–018 | Fixed and deployed, regression tests in place (BUG_REGISTER, BUG_TRACKER) |
| BUG-005 | Verified on the production Worker. The owner accepted it on 12-17. A real Phantom check is part of the manual checks (§6), not a bug |
| BUG-009 | Fixed. The first **scheduled** backup passed on 12-18 (run 50254711856: 64 tables, 721 rows, restore test OK). The restore drill passed on 12-17 |
| Phone lag / still animations (12-18) | Fixed and deployed: 8b5f35f and ab59d7b (VISUAL_EFFECTS.md) |
| BUG-021, C-1 | Fixed and deployed in `4702bd0` (owner-approved, 12-18), still live in `4b7be67`. BUG-021 (`8e0c1b5`): the old code fails its e2e test 12 of 12 (BUG_REGISTER). C-1: roadmap text in 6 locales. Moved here 12-19; the rows said "on branch" |

### 1.3 Two old notes, settled from the code (not a new audit)

- **Launch Simulator "405"** (12-17 beta report): `src/app/api/simulator/route.ts` exports only `POST`. The QA harness
  sent the wrong method. **Not a bug.** The simulator is covered by e2e tests.
- **Curve balance read without retry**: confirmed in code. Became **BUG-021**, now fixed and deployed (§1.2).

### 1.4 Content

| ID | What | Fix |
|---|---|---|
| C-1 | The site roadmap item "Backups" still says the first scheduled backup has not been seen. It was seen on 12-18 | Update the text in 6 locales (F-3). **Done and deployed** in `4702bd0`, 12-18 (§10) |

## 2. Severity split

| Level | Count | Items |
|---|---|---|
| Critical (P0) | **1** | BUG-022, since 2026-12-22: production database down. Fix on `master-overhaul`, not deployed |
| High (P1) | **1** | BUG-002 |
| Medium (P2–P3) | **2** | BUG-008 (fixed, not verifiable without load), BUG-020 (GitHub-side) |
| Low (P4, test, content) | **1** | BUG-019 (external rate limit; the display fix is deployed). TEST-1 closed 12-19: fix deployed, release matrix 0 flaky. BUG-021 and C-1 closed: deployed in `4702bd0` |
| **Total open** | **5** | |

**Release blockers: 2** (BUG-022 since 12-22). BUG-002 (time-based evidence or the Paid plan). TEST-1 was the second; its fix is
live and the release commit's matrix showed 0 flaky.
Everything else is accepted or a small fix.

## 3. Audits: what will not be repeated

These were done and passed. They are **not repeated**.

| Audit | Date | Record |
|---|---|---|
| Full QA audit (pages, APIs, security probes, chain) | 12-10 | QA_FULL_AUDIT_REPORT.md |
| Security review and audit package | 12-10 → 12-12 | SECURITY_AUDIT_REPORT.md, SECURITY_REVIEW.md, AUDIT_PACKAGE.md |
| Transaction integrity | 12-12 | TRANSACTION_INTEGRITY_REPORT.md |
| Smart-contract property and invariant tests; Devnet evidence (token 102, curve 29, launchpad 30 PASS) | 12-12 → 12-17 | TEST_EVIDENCE.md, EVIDENCE.md |
| Live Devnet QA and public-beta readiness | 12-16 → 12-17 | LIVE_QA_REPORT.md, PUBLIC_BETA_READINESS_REPORT.md |
| Comprehensive engineering audit (P0–P4 register) | 12-17 | COMPREHENSIVE_ENGINEERING_AUDIT.md, BUG_REGISTER.md |
| Stability validation (BUG-009/005/008/002) | 12-17 | STABILITY_VALIDATION_REPORT.md |
| BUG-002 root cause and plan comparison | 12-18 | BUG002_FINAL_REPORT.md |
| Accessibility (axe, WCAG 2.2 AA automated rules, 21 pages) | 12-16 | ACCESSIBILITY.md |
| Mainnet readiness (for the later phase) | 12-10 → 12-12 | MAINNET_READINESS_REPORT.md |

**Rule for reopening an area.** An area is looked at again only when one of these happens:
1. a test that passed starts failing;
2. the daily check crosses a threshold (§7);
3. a tester reports a reproducible problem with a page address and time;
4. a code change touches that area. Then only that change is reviewed, not the whole area.

## 4. Fixes, in order, with acceptance criteria

All code fixes go on one branch from production and ship in **one release deploy**. The deploy needs the owner's
approval, as always.

| # | Item | Work | Acceptance criterion (all must hold) |
|---|---|---|---|
| F-1 | TEST-1 flaky Firefox test | Find why the tab click does not show "Sale program is not live yet" in time in Firefox. Fix the test's wait, or the page if the page is at fault. Never hide the test | The test passes in **5 consecutive** browser-matrix runs with **0 flaky** in Firefox and WebKit. Every other test still passes |
| F-2 | BUG-021 balance read retry | `useTokenBalance`: retry a failed read a few times with backoff (bounded), and keep the last known balance | A unit or e2e test where the first balance read fails and a later one succeeds: the sell presets become enabled without a reload. The test fails on the old code. At most 3 extra RPC calls per failure |
| F-3 | C-1 roadmap text | Update the "Backups" item in 6 locales | i18n check 0 problems. The text matches BUG-009's state |
| F-4 | CRON_SPLIT decision | Read the 12-19 daily check: kills per trigger against the split-off baseline | If slot kills rose: `CRON_SPLIT` off in the same release deploy. If not: keep it. Either way, record the decision in BUG002_FINAL_REPORT §7 |
| F-5 | Release deploy | Push F-1…F-4 to `main` (with approval) | Deploy run green. Smoke test: build = release commit, database and Devnet RPC operational, `mainnetEnabled: false`. Browser matrix green with 0 flaky |

Explicitly **not** in this plan (accepted or later):
- BUG-008 and BUG-019: accepted;
- U-1, the curve "not enough SOL" check without network fee and rent: the simulation catches it before signing. Later;
- dependency advisories S-5 and L-1: need the web3.js migration. Mainnet phase;
- new features.

## 5. Features: ready vs incomplete

Status on Devnet. **No feature handles real money.** Mainnet is off. Launchpad, Trading Vault and other financial
features stay disabled for real funds by owner rule.

### Ready for the Devnet beta (evidence in the records)

| Feature | Evidence |
|---|---|
| Wallet sign-in (SIWS), Google sign-in, sessions, roles | e2e + live checks; CSRF and replay protection |
| Token Creator (SPL and Token-2022), management, recovery after a closed tab | Devnet evidence 102 PASS; BUG-005 verified on production |
| Fee receipts, Transaction Center with realized/unrealized P&L (branch `complete-partials`, not deployed) | Integration + e2e; BUG-018 fixed; P&L: 11 unit + 6 DB + 1 e2e |
| Bonding curve: create, buy, sell, graduation, CPMM migration, LP lock, vesting | Devnet evidence 29 PASS. Sell UI: BUG-021 (F-2) |
| Launchpad fixed-price sale program | Devnet evidence 30 PASS |
| Trust Score, scanners, launch intelligence, simulator, analytics, ranking, creator reputation | Unit + e2e |
| Portfolio, watchlists, price alerts, in-app and web-push notifications | APIs 200 live; e2e |
| Support tickets, profile, settings, Creator Studio, Security Center | Integration + e2e + live |
| Developer API (keys, `/api/v1`, webhooks) | Live security script 23/23 |
| Six languages, RTL, themes, quantum style, visual effects, phone performance | i18n 0 problems; e2e desktop + phone; Firefox/WebKit |
| Backups with restore test; deploy pipeline with smoke test; rollback exercised | BUG-009; PRODUCTION_READINESS ops table |

### Incomplete or limited (stays labelled as such in the site roadmap)

| Feature | Gap | Needed |
|---|---|---|
| Swap, limit orders, DCA | Jupiter orders are Mainnet-only; quotes work on Devnet | Mainnet phase |
| Copy trading | Paper mode and the Devnet on-chain stage work; more bot upgrades; on-chain parts unaudited | Audit, then the Mainnet phase |
| Trading Vault | Devnet only, awaiting audit; disabled for real funds | Audit |
| Curve program, launch protection, liquidity lock | Devnet verified, awaiting audit | Audit |
| Admin | Ready-made Moderator role finished on branch `complete-partials` (5 DB tests). Admin functions not run with the owner's wallet; the Admin Center is not in the automated accessibility scan | Owner check removed (§10); stays a stated limit |
| Operator alerts by email / Telegram | Built; credentials not set | Owner |
| Observability | No external uptime monitor (BUG-020) | Owner choice |
| Accessibility | Automated WCAG scan now covers 54 pages, 19 of them signed in, 0 serious or critical, plus a bell test (branch `complete-partials`); manual screen-reader review not done | Later |
| Governance | Non-binding polls by design | Owner decision for anything binding |
| Multi-DEX (Meteora), third-party locker reading, selling sponsored slots | Not built | Later features |

## 6. Final stability checklist (run once on the release build)

Automated, on the release commit:
- [ ] `tsc` and eslint clean; i18n check 0 problems
- [ ] vitest: all pass (currently 723 passed, 1 skipped)
- [ ] Playwright desktop + phone: all pass (currently 242/242)
- [ ] Browser matrix: Firefox and WebKit pass with **0 flaky** (F-1)
- [ ] `npm run build` and `cf:build` exit 0
- [ ] Rust program tests pass (CI)

Live, read-only, after the release deploy:
- [ ] `/api/health`: build = release commit, `mainnetEnabled: false`
- [ ] `/api/status`: database and Devnet RPC operational
- [ ] All six locales load on a phone and a desktop with no page errors (one pass, no loops)
- [ ] Daily check (`production-analytics`, coldstart, 24 h): guard rails OK
- [ ] Latest scheduled backup green, restore test OK

Manual checks: **removed from the finish criteria by owner decision on 2026-12-18** ("آره حذف کن", "yes, remove"). They are
not required and not done. What they would have covered, and what covers it instead:
- Real Phantom extension on a desktop: sign in, create a Devnet token, see it in My Tokens with a receipt. Covered by e2e
  tests with a test wallet; **real Phantom on a real desktop not checked**
- Real phone (Phantom app or its in-app browser): sign in and one curve buy on Devnet. Covered by e2e tests with an emulated
  phone and a test wallet, and by the Devnet evidence run; **no real phone or real Phantom app checked**
- A phone with "reduce motion" on: "Keep moving" makes the animations run. Checked on the live site with an emulated
  reduced-motion phone (VISUAL_EFFECTS.md); **no real phone checked**
- Admin wallet: open the admin finance page (read only). Covered by e2e tests with a test admin; **not opened with the
  real admin wallet**
- Tester notice to the test group (BUG002_FINAL_REPORT §6): not sent. Testers are not told about the changes

## 7. Done means: measurable finish criteria

Stable Devnet Beta 1.0 is declared when **all** of these hold, counted from the release deploy (F-5):

| # | Criterion | Measure | Source |
|---|---|---|---|
| 1 | No error 1102 for real visitors at a meaningful rate | **7 consecutive daily checks** with real-browser kills **≤ 1 %**, no more than 2 killed runs in a row on any cron trigger, and no tester report of repeated 1102 pages. If any check fails, the owner chooses: the Paid plan, or reset the 7-day count after a fix | `production-analytics` daily run |
| 2 | Backups work on schedule | A green scheduled backup on **7 of 7 days** (late starts are fine), each with a passing restore test | `db-backup.yml` runs |
| 3 | No open P0/P1 without a decision | P0 = 0. P1 = 0, or BUG-002 closed by criterion 1 or by the Paid plan | BUG_REGISTER |
| 4 | A dependable test gate | §6 automated list all green, 0 flaky, on the release commit | CI |
| 5 | ~~Real devices~~ | **Removed by owner decision, 2026-12-18.** The final status record must say: not checked with a real wallet on a real device | — |
| 6 | Freeze | No deploy in the 7 days except P0/P1 fixes. A P0/P1 fix restarts the 7-day count | Deploy history |
| 7 | One status record | PRODUCTION_READINESS classification changed to **STABLE DEVNET BETA**, with links to the evidence above | docs |

## 8. After the finish (separate phase, not started)

Mainnet needs, at least, owner decisions and work that this plan does not include:
- an external audit of the programs and the executor (H-4);
- a Squads multisig for program upgrade authority (H-3);
- a hardware wallet for the admin (H-2);
- CSP enforcement (M-5) and WAF rate limits (M-6);
- a domain and email alerts (L-4, M-2);
- the treasury funding (M-4) and the final $OZRN allocations (owner approval);
- the web3.js migration (S-5);
- the Mainnet switch itself.

None of it starts without the owner.

## 9. Remaining work in numbers

| Who | Count | Items |
|---|---|---|
| Engineering (one branch, one deploy) | **5** | F-1 flaky test, F-2 balance retry, F-3 roadmap text, F-4 cron-split decision, F-5 release deploy and checks |
| Observation (automatic, daily) | **7 days** | Daily check + backup, from the release deploy |
| Owner | **0** | The release deploy was approved and done on 12-18. Manual checks, tester notice and BUG-008 / BUG-019 acceptance were removed by owner decision on 12-18 |
| Owner, only if a threshold is crossed | 1 | Workers Paid plan (BUG-002) |

**Timeline:**

| When | What |
|---|---|
| 12-19 04:41 UTC | Daily check gives the CRON_SPLIT recommendation (F-4) |
| 12-19 → 12-20 | F-1…F-3 on a branch, with tests; the owner is asked to approve the release deploy |
| Release deploy + 7 days (earliest about 12-27) | Criteria 1–7 checked; Stable Devnet Beta 1.0 declared, or the failing criterion is named with its evidence |

## 10. Progress (2026-12-18, branch `stable-beta-fixes`; deployed the same day, see the end of this section)

The branch starts from production `ab59d7b`. Nothing is deployed; F-5 needs the owner's approval.

| # | Commit | State | Evidence |
|---|---|---|---|
| F-1 TEST-1 | `f8e1496` | Cause found and reproduced; test fixed. Matrix check below | See "F-1 cause" |
| F-2 BUG-021 | `8e0c1b5` | Fixed with tests | See "F-2" |
| F-3 C-1 | `4702bd0` | Text updated in 6 locales. The item stays "partial" until 7 scheduled backups in a row | i18n check: 4359 keys, 0 problems |

**F-1 cause.** The test was not slow in Firefox; it expected the wrong state. The sale program
`9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3` is executable on Devnet. The old test read the program state itself and,
when that read was falsy, waited for "Sale program is not live yet", the text for a program that is **not** deployed.
The read is `null` ("unknown") when the server's first RPC check fails and no earlier value is cached, as in a fresh CI
server. The page never shows that text for a deployed program: it shows "No on-chain sale" when its own read works, or
"Network status unknown" when it fails. Reproduced locally with a preload that fails the first program
reads with 429:
- first two reads fail: old test fails with the CI message; new test passes;
- every read fails: old test fails; new test passes;
- normal server: both pass.

The new test accepts each honest state (`true`, `false`, `null` → "No on-chain sale", "Sale program is not live yet",
"Network status unknown"), and clicks the tab until it is selected, since the tab is in the server HTML before React
attaches its handler. Locally: 12 of 12 repeats passed (`--repeat-each=12 --workers=4`). **Inferred, not measured:**
why the first program read fails in CI (a cold connection or a Devnet rate limit).

**F-2.** `useTokenBalance` tries a failed read again after 1, 2 and 4 s: at most 3 extra reads per failure. A 429 is not
retried again, because the Solana RPC client already retried it. The last balance read for the same wallet and mint
stays; only the newest read may set the balance; a balance never shows for another wallet or mint; retries stop on
unmount. Tests:
- `tests/unit/read-retry.test.ts` (6): first read works; fails twice then works (pauses 1 s, 2 s); gives up after 3 extra
  reads; a 429 is not retried; stops when no longer wanted.
- `tests/e2e/curves.spec.ts` "a failed wallet balance read is tried again, without a reload (BUG-021)": every
  `getBalance` in the first 2 s answers 502, later ones work. The curve page must show "Balance: 1.5 SOL" without a
  reload, and reading must stop once it works. **Old hook: failed 12 of 12 runs. New hook: passed 12 of 12.**
- Difference from the acceptance text: the test curve (`9wqhzaEy…`) has migrated, so its sell presets stay off by design
  whatever the balance. The test checks the balance line, which is read by the same hook that feeds the presets.
- Why 2 s: with the old hook the page reads the balance at mount and again when the wallet finishes connecting, measured
  at up to about 1 s apart under parallel load. A 0.7 s window let the old hook pass 2 of 8 runs.

**Local checks on `4702bd0`:** `tsc` clean; lint clean; unit 729 passed / 1 skipped (one earlier full run had 1 failure
whose name was lost because its output was cut off; it did not come back in 5 further full runs); full e2e, desktop and
mobile Chromium: **243 passed** (242 + the new test); `npm run build` and `cf:build` OK.

**Browser matrix on the branch (F-1 acceptance: 5 consecutive runs, 0 flaky):**

| Run | ID | Firefox | WebKit |
|---|---|---|---|
| 1 | [50308266060](https://github.com/shahrozrzm/OZRAN/actions/runs/50308266060) | 216 passed, 6 skipped, **0 flaky** | 240 passed, 3 skipped, **0 flaky** |
| 2 | [50310686225](https://github.com/shahrozrzm/OZRAN/actions/runs/50310686225) | 216 passed, 6 skipped, **0 flaky** | 240 passed, 3 skipped, **0 flaky** |
| 3 | [50312555426](https://github.com/shahrozrzm/OZRAN/actions/runs/50312555426) | 216 passed, 6 skipped, **0 flaky** | 240 passed, 3 skipped, **0 flaky** |
| 4 | [50314448321](https://github.com/shahrozrzm/OZRAN/actions/runs/50314448321) | **did not run**: the Postgres image pull from public.ecr.aws failed 3 times with "Data limit exceeded" | 240 passed, 3 skipped, **0 flaky** |
| 5 | [50316549961](https://github.com/shahrozrzm/OZRAN/actions/runs/50316549961) | 216 passed, 6 skipped, **0 flaky** | 240 passed, 3 skipped, **0 flaky** |
| 6 | [50319272077](https://github.com/shahrozrzm/OZRAN/actions/runs/50319272077) | 216 passed, 6 skipped, **0 flaky** | 240 passed, 3 skipped, **0 flaky** |

- **Firefox: 5 runs with test results, 0 flaky** (before: flaky in 11 of the last 14). **WebKit: 6 of 6, 0 flaky.**
- Run 4's Firefox job never started its tests (registry limit, an infrastructure failure, first of its kind in the last
  25 matrix runs), so the 5 Firefox results span 6 runs. Run 6 was added for that reason.
- The CI reporter names only failed and flaky tests. The counts show the rest: Firefox 214 passed + 1 flaky → 216
  passed, WebKit 239 → 240, skipped unchanged (6 and 3). So the BUG-021 test ran (it was not skipped) and the draft
  lifecycle test passed first time, in every run.
- **F-1 is met on the branch.** It is checked again on production after the release deploy (F-5).

### Release deploy of F-1…F-3 (owner-approved, 2026-12-18)

The owner chose to publish F-1…F-3 now, before the F-4 check ("الان منتشر کن", "publish now"). If F-4 changes
`CRON_SPLIT`, that is a separate small deploy, with its own approval.

- `main` fast-forwarded `ab59d7b` → `4702bd0`. Deploy run
  [50323541864](https://github.com/shahrozrzm/OZRAN/actions/runs/50323541864): success. Cloudflare version
  `ec75aca9-7906-4da0-add0-638b4c0d992d`.
- Smoke test: `/api/health` build `4702bd0f357b`, `mainnetEnabled: false`; `/api/status`: database and Devnet RPC
  operational. Home page in 6 locales, `/app`, `/fa/app`, curves, trade and status pages: 200.
- Roadmap "Backups": the new text is live in all 6 locales; the old "has not been seen yet" text is gone.
- BUG-021 on production: the e2e test run against the live site passed (`E2E_BASE_URL`, 1 run; the failing balance
  reads are made in the test browser only, nothing is sent to Devnet for them).
- Production browser matrix [50323541803](https://github.com/shahrozrzm/OZRAN/actions/runs/50323541803): Firefox
  216 passed / 6 skipped / **0 flaky**; WebKit 240 passed / 3 skipped / **0 flaky**.
- Not checked: a real Phantom wallet with a real failed RPC read. The manual checks were later removed by owner decision (§6).
- Previous production for a rollback: `ab59d7b` (Cloudflare `ffae3d18`). A rollback needs its own approval.

### Owner decision: no manual work (2026-12-18)

The owner does not want to do the manual checks, the tester notice or the BUG-008 / BUG-019 acceptance ("نه نمیخوام این کارو
کنم", then "آره حذف کن"). Changes made to this plan:
- §6 manual checks and §7 criterion 5 removed. The final status must state the limit: **not checked with a real wallet
  on a real device**.
- BUG-008 and BUG-019 stay open as known limitations. They do not block the release.
- Owner work left: **0**. The finish now depends only on criteria 1–4, 6 and 7 (time-based and automatic).
- Earliest finish: **2026-12-25** if F-4 keeps `CRON_SPLIT` as it is; **2026-12-26** if F-4 needs a deploy (it restarts the
  7-day count).

### Partial items finished (2026-12-18, branch `complete-partials`, **not deployed**)

Asked by the owner: finish the incomplete and limited parts and bring the site's roadmap up to date. The branch starts
from production `4702bd0`; its last commit is `4b7be67`. Nothing was deployed, bought or switched on; no production
data, key or financial setting was touched. **A deploy of this branch restarts the 7-day count of §7 criterion 6** and
needs the owner's approval.

| Commit | What | Evidence |
|---|---|---|
| `3b21385` | Transaction Center: realized and unrealized profit and loss (average cost, in SOL). Counts curve trades and swaps with SOL that OZRAN recorded, with OZRAN and creator fees; network fees are not counted. Unrealized P&L uses a real price only (indexed curve reserves, or the Raydium pool read in the browser for a migrated token) and says "unknown" otherwise. A sale of tokens bought outside OZRAN is marked and left out | `tests/unit/pnl.test.ts` 11, `tests/integration/pnl.db.test.ts` 6, e2e "profit and loss comes from the user's own recorded curve trades" |
| `516c7f6` | Admin: the ready-made Moderator role now reviews projects, answers support tickets and restricts abusive accounts. Existing roles never change by themselves: the role page shows when a role differs from its preset, and "Use preset" only selects it; Save goes through the audited role change | `tests/integration/admin-moderator.db.test.ts` 5 (allowed actions, refusals with 403, audit entries, no automatic change) |
| `b4b5bf4` | Wallet scanner: full automated tests; explorer link label translated | `tests/unit/scan-wallet.test.ts` 13, `tests/e2e/wallet-scanner.spec.ts` 5 |
| `8591b5e` | Accessibility: the axe scan now covers 54 pages (35 public, 19 signed in); fixed what it found (button names, small targets, a scroll region without keyboard access, a nested interactive card). Remaining English words translated in es, ru, zh | `tests/e2e/a11y.spec.ts`; [ACCESSIBILITY.md](ACCESSIBILITY.md) |
| `29dd51b` | Site roadmap: Markets, Transaction Center and Admin operations → completed; Languages → partial (manual screen-reader review not done). Texts in 6 locales; Docs page "Portfolio" gets a P&L section | `ROADMAP_REVIEWED = 2026-12-18`; i18n check |
| `2b6dca6` | OpenAPI document lists the new `GET /api/me/pnl` | `tests/unit/openapi.test.ts` |
| `2c52964` | Notifications bell: badge and name show the same count text in the same digits (up to 99, then 99+). Found by the WebKit CI run, see below | a11y test "the notification bell's name contains the count its badge shows" (fails on the old badge) |
| `fa7d5c0`, `4b7be67` | Tests only: the sale card is checked in its own test with the list, passport and activity answered in the test (random address, no Devnet reads); the on-chain sale test is back to its original steps | `tests/e2e/sale-room.spec.ts` (the card test fails on the old nested card) |

**What the browser matrix found on this branch, and what was done:**
- Run [50351145225](https://github.com/shahrozrzm/OZRAN/actions/runs/50351145225) (`2b6dca6`): Firefox passed. WebKit:
  1 failed, 2 flaky.
  - **Real bug (fixed in `2c52964`).** The bell's badge showed Latin digits and "9+", while its name used the
    locale's digits and the real count. So axe `label-content-name-mismatch` failed in Persian and Arabic for any unread
    count, and in every language above 9. The first accessibility fix (`8591b5e`) had not covered this. The local scan
    passed only because axe could run before the unread count arrived. Reproduced in Chromium with 3 and 12 unread.
    Signed-in scans now wait for the badge.
  - **Test race (fixed).** The new card click in the sale test made the URL check pass before the form's navigation
    ended, and that navigation interrupted the next page load.
  - `support.spec` "read ECONNRESET" (flaky, passed on retry): the dev server dropped a connection. It did not come back
    in later runs. Not investigated further.
- Run [50356510210](https://github.com/shahrozrzm/OZRAN/actions/runs/50356510210) (`2c52964`): Firefox failed the new
  bell test. Going from a Persian page to `/en/app` kept Persian in that browser, although the server's redirect sets
  `NEXT_LOCALE=en` (checked with a local production server). The test now starts in English. WebKit: the sale test
  typed before React ran the form.
- Run [50358807294](https://github.com/shahrozrzm/OZRAN/actions/runs/50358807294) (`fa7d5c0`): Firefox passed. WebKit:
  the passport did not appear after the extra card click, twice. **Inferred, not measured:** the click opened a full
  sale room (many public Devnet reads) just before the checked passport. The on-chain test was restored to its original
  steps, and the card got its own test without Devnet reads.

**Checks on the final commit `4b7be67`:**
- `tsc` clean; lint clean; i18n 4391 keys, 0 problems; secret scan 1011 files, 0 flagged (on `2b6dca6`; later commits
  change one component, translations and tests).
- Unit and DB tests: **764 passed, 1 skipped, 0 failed.**
- Full e2e, desktop and mobile Chromium: **284 passed, 0 failed.** An earlier full run (on `2b6dca6`) had 1 failure,
  `push.spec.ts` "watched wallet activity notifies once", which reads live Mainnet history through the public RPC. It
  passed when run again and in both later full runs; no watched-wallet code changed. It is recorded as
  network-dependent.
- `cf:build` OK (local; Mainnet off in the build). `npm run build` OK in CI (Firefox job). Worker bundle on `2b6dca6`:
  32,045 KiB (6,847 KiB gzip) by `wrangler deploy --dry-run` (no upload). That is close to the last recorded production
  size (31.8 MB, 6.8 MB gzip in BUG_REGISTER).
- Browser matrix: run [50361590089](https://github.com/shahrozrzm/OZRAN/actions/runs/50361590089): Firefox **257
  passed, 6 skipped, 0 flaky**; WebKit **281 passed, 3 skipped, 0 flaky**. Run [50363645350](https://github.com/shahrozrzm/OZRAN/actions/runs/50363645350): Firefox **257 passed, 6
  skipped, 0 flaky**; WebKit **281 passed, 3 skipped, 0 flaky**. Two clean runs in a row on the final commit.

**Site roadmap now:** 10 completed (was 7), 7 partial, 4 awaiting audit, 2 awaiting the owner, 1 planned.

**Not finished, and why they cannot be finished under the current rules:**

| Roadmap item | What blocks it |
|---|---|
| Foundation | Occasional 1102 errors on the Free plan; the Paid plan is the owner's decision (declined) |
| Notifications (operator email / Telegram) | Credentials belong to the owner |
| Observability | An external uptime monitor is the owner's choice (BUG-020) |
| Copy trading (partial); Trading Vault, curve program, launch protection, liquidity lock (awaiting audit) | An external audit, and the Mainnet phase for copy trading; financial features stay off for real funds |
| Multi-DEX (planned) | Not built; a later feature |
| Governance | Non-binding by design; anything binding is the owner's decision |
| Backups | Needs 7 scheduled backups in a row (earliest about 2026-12-25) |
| Mainnet, external audit | Owner |
| Languages | A manual screen-reader review |

### Release deploy of `complete-partials` (owner-approved, 2026-12-18)

The owner chose to publish now ("الان انتشار کن", "publish now"), knowing it restarts the 7-day count.

- `main` fast-forwarded `4702bd0` → `4b7be67`. Deploy run
  [50367920870](https://github.com/shahrozrzm/OZRAN/actions/runs/50367920870): success, including its live smoke test.
  Cloudflare version `ea9fa59a-f43c-498e-b5f2-8909820b3d94`, deployed 19:14 UTC.
- Production database: "No pending migrations to apply" (the branch has no migration). The "applied" lines in the
  log belong to the empty CI test database.
- Checks after the deploy (read-only):
  - `/api/health`: build `4b7be67787d7`, `mainnetEnabled: false`.
  - `/api/status`: database, storage and Devnet RPC operational. DexScreener "down, rate limited" is the external
    provider, not this deploy.
  - Home in 6 locales, `/app`, `/fa/app`, roadmap, `/docs/portfolio`, Transaction Center, sale verification and wallet
    scanner pages: 200.
  - `/api/me/pnl` and `/api/admin/roles` without sign-in: 401.
- New texts live: the Persian and English roadmap show the new Transaction Center text; `/docs/portfolio` has "Profit
  and loss"; the Spanish roadmap has the new translations.
- e2e against the live site (`E2E_BASE_URL`, read-only, no sign-in, so no production user is created): the sale card
  test and the accessibility scan of `/fa`, `/fa/roadmap`, `/app/launchpad/verify` and `/app/scanner/wallet`, 5 of 5
  passed.
- Production browser matrix [50367920833](https://github.com/shahrozrzm/OZRAN/actions/runs/50367920833):
  - Firefox: **257 passed, 6 skipped, 0 flaky**.
  - WebKit: **280 passed, 3 skipped, 1 flaky**. The flaky test is `neon-fx.spec.ts` "keep moving brings back every
    animation": after a reload, no card's scroll reveal ran within 15 s; it passed on retry. No file on this branch
    touches motion code. It is the first flaky result of this test (0 on the `4702bd0` production run and in both branch
    runs). Investigated afterwards: the cause is in the test, see "TEST-1, WebKit" below.
- Not checked: the signed-in features (P&L, Moderator role, the bell) on production with a real account; they are
  covered by local and CI tests only.
- **7-day count restarted** at 2026-12-18 19:14 UTC; earliest finish about 2026-12-25 19:14 UTC. The daily scheduled
  check was updated to count from this deploy.
- Previous production for a rollback: `4702bd0` (Cloudflare `ec75aca9`). A rollback needs its own approval.

### TEST-1, WebKit: the "keep moving" reload test (2026-12-18, branch `test1-reveal-reload`, not merged, not deployed)

**Symptom.** Production browser matrix [50367920833](https://github.com/shahrozrzm/OZRAN/actions/runs/50367920833)
(`4b7be67`), WebKit: `neon-fx.spec.ts:321` failed once at line 348 (`revealed > 0` stayed 0 for 15 s after the reload)
and passed on retry.

**Cause (confirmed): the test, not the page.**
- The test clicks the "keep moving" switch (Playwright scrolls it into view, about 1,190 px down), scrolls back to the
  top, reloads, and expects the scroll reveal to pick up at least one card below the first screen.
- Browsers bring a reloaded page back to its old scroll position. In WebKit this sometimes happened even though the
  page had been scrolled back to the top just before the reload.
- Diagnostic run [50401749919](https://github.com/shahrozrzm/OZRAN/actions/runs/50401749919) (branch
  `test1-diag`: the test 40 times in WebKit, no retries, with a recorder for scroll and reveal events):
  **1 failure in 40**. In the failing run:
  - the page was at `scrollY` 1,190 at 689 ms after the reload (1,264 later);
  - the settings page has three cards; at that position all three start above the bottom of the 720 px screen
    (tops −894, −315 and 479 px);
  - the scroll reveal hides only blocks that start below the screen, by design ("content already on screen is never
    hidden"), so it rightly hid nothing and the count stayed 0;
  - "keep moving" was on (`data-force-motion="on"`, saved `fxForceMotion: true`), so motion settings did not block it.
- Reproduced on purpose in Chromium: without the scroll back to the top, Chromium restores 1,184–1,258 px and the old
  check failed in **5 of 6** runs (the one pass restored 836 px, where one card was still below the screen). With the
  scroll to the top it had passed 30 of 30 locally, which is why the failure was WebKit-only.
- Also seen, not the cause: in WebKit's dev mode the scroll reveal can run before React hydrates the settings tabs.
  React then logs a hydration warning about the `rv-pending` class (in every saved WebKit job log, passing runs too,
  and locally in Chromium). The class stays in place, so the reveal still works.
- User impact: none. A reloaded page keeps its scroll position, nothing on the screen is hidden, and cards below the
  screen still reveal.

**Fix (test only; no app code changed).** `tests/e2e/neon-fx.spec.ts`, commit `7bf4674` on `test1-reveal-reload`
(from `4b7be67`):
- After the reload, the test no longer depends on where the browser puts the page:
  - it proves the reveal runs with a block added far below the screen (its top margin is taller than the screen, so it
    is below the screen at any scroll position);
  - a new safety check: no block on the screen, or above it, is left hidden.
- The scroll to the top before the reload is removed, so every run now covers the restored-scroll case.
- The reduced-motion test also checks that the same block is not picked up.

**Checks.**
- Local Chromium, dev server: the two changed tests passed 20 of 20, all with a restored scroll position.
- Deliberate breakage, each restored afterwards:
  - the reveal hook ignores "keep moving": the keep-moving test failed at the new check, 2 of 2;
  - the reveal runs although motion is off: the reduced-motion test failed (at the existing count check), 2 of 2;
  - on-screen cards hidden and the observer switched off: the new safety check failed in 1 of 2 runs (in the other, a
    scroll event revealed them first). It is a partial guard, not a full one.
- CI, branch `test1-reveal-reload` (normal matrix, retries 1 as usual),
  [50406587921](https://github.com/shahrozrzm/OZRAN/actions/runs/50406587921): Firefox **257 passed, 6 skipped,
  0 flaky**; WebKit **281 passed, 3 skipped, 0 flaky**.
- CI, branch `test1-verify` (the fix plus a temporary workflow, no retries),
  [50406583699](https://github.com/shahrozrzm/OZRAN/actions/runs/50406583699):
  - the two changed tests 100 times each in WebKit: **200 of 200 passed** (every run reloads a scrolled-down page, the
    case that failed before);
  - the whole `neon-fx.spec.ts` 3 times: 39 passed, 9 skipped (each round: one test that needs a software
    renderer and two phone tests that only run in Chromium), 0 failed;
  - the whole WebKit suite once with no retries: **281 passed, 3 skipped, 0 failed**.
- `test1-diag` and `test1-verify` are temporary diagnostic branches. Never merge them.

**Not merged; no deploy.** Merging to `main` deploys and restarts the 7-day count. This change goes with
the next approved release, together with the BUG-020 guard test (`bug020-schedule-guard`). Release criterion 4
is met only when the release commit's own matrix shows 0 flaky.

### BUG-019: provider rate limit shown as "No results" (2026-12-19, branch `bug019-market-ratelimit`, not merged, not deployed)

Full record: BUG_REGISTER, BUG-019.

- **Real traffic** (Workers Logs, read-only): 0 × 502 on any API route since the 429-retry deploy (34 h, 146 market
  requests), against 44 market 502s in the 131 h before. Real searches are rare (5 in 7 days), so this does not prove a
  fix. The remaining cause is Jupiter's free-tier rate limit, which we do not control.
- **User-facing defect, reproduced:** a failed search showed "No results", as if the token did not exist. Market error
  cards showed raw English ("jupiter is unavailable (rate limited)") in every locale.
- **Fix (a80b23b):** the search palette shows the error instead; `UPSTREAM_ERROR` is translated in 6 locales ("busy" for
  a rate limit, "not answering" otherwise). Display only: no extra retries and no longer worker holds.
- **Tests:** `tests/e2e/search-errors.spec.ts`, 4 tests; all 4 fail on the old components and pass with the fix.
- **Follow-up:** the Mainnet-only trade token picker has the same display problem. Fix it before the Mainnet phase.

**Not merged; no deploy.** It goes with the next approved release, with the TEST-1 fix and the BUG-020 guard test.

### Release candidate `release-rc1` (2026-12-19, not merged, not deployed)

One branch with the three fixes that were waiting, so they can go out in one approved deploy.

- **Base:** production `4b7be67`. Three commits on top, each with the same file contents as its fix branch (checked
  with `git diff`):

  | Commit | Fix | From |
  |---|---|---|
  | `34fad40` | TEST-1: the keep-moving reload test no longer depends on where a reloaded page is scrolled | `7bf4674`, `test1-reveal-reload` |
  | `6c255d2` | BUG-020: guard test for the scheduled workflows | `33361ef`, `bug020-schedule-guard` |
  | `03a8fbf` | BUG-019: a busy provider is shown as such, not as "No results"; `UPSTREAM_ERROR` translated in 6 locales | `a80b23b`, `bug019-market-ratelimit` |

  - Changed: 11 files (2 components, 6 locale files, 3 test files). No server code, database, migration, key,
    financial setting or Mainnet flag is touched.
- **The same checks as the deploy gate** (local, Postgres): no pending migrations; types clean; `eslint .` clean;
  translations 4,393 keys, 0 problems; unit and integration tests **770 passed, 1 skipped** (135 files; 6 more than
  production, from the BUG-020 guard test).
- **Cloudflare build** (`npm run cf:build`, local, nothing uploaded): passed. Worker size from `wrangler deploy
  --dry-run`: 32,051.28 KiB, gzip **6,848.33 KiB**. The `4b7be67` production deploy reported 32,044.18 KiB, gzip
  6,846.68 KiB (+1.65 KiB gzip).
- **Browser tests, no retries:**
  - Chromium, local (desktop and phone smoke): **288 passed, 0 failed**;
  - Firefox/WebKit matrix on the branch (no secrets, no deploy),
    [50441402930](https://github.com/shahrozrzm/OZRAN/actions/runs/50441402930): Firefox **261 passed, 6 skipped,
    0 flaky**; WebKit **285 passed, 3 skipped, 0 flaky** (the matrix uses its usual 1 retry; no test needed it).
- Pushing the branch started no other workflow: deploy, Devnet program deploy and security scans run only from
  `main`. The last deploy run is still `4b7be67`.

**Not merged; no deploy.** Merging into `main` deploys to production and restarts the 7-day count
(release criterion 1). Recommended: merge after the count ends (earliest 2026-12-25 19:14 UTC), with the owner's
explicit approval. The branch sits directly on `4b7be67`, so the merge is a fast-forward while production does not
move. Release criterion 4 (0 flaky) is judged on the matrix of the merged commit itself; this branch's matrix is the
preview.

### Release deploy of `release-rc1` (owner-approved, 2026-12-19)

The owner asked for this release to go out now ("نه همین الان منتشر کن", 2026-12-19), knowing that it restarts the 7-day
count.

- `main` fast-forwarded `4b7be67` → `03a8fbf` (the three commits in the table above). Deploy run
  [50444009247](https://github.com/shahrozrzm/OZRAN/actions/runs/50444009247), every step green:
  - gate: types, lint, translations (4,393 keys, 0 problems), unit and integration tests **770 passed, 1 skipped**;
  - production database: no pending migrations (nothing applied);
  - network selection: Mainnet **false**, Launchpad Mainnet **false**;
  - Worker 32,050.09 KiB, gzip 6,847.98 KiB; Cloudflare version **`1aeb90cd`**, live at **04:41:47 UTC**;
  - post-deploy smoke: live build `03a8fbf942a1`, database and Devnet RPC operational.
- **Checks on the live site** (after the deploy):
  - `/api/health`: build `03a8fbf942a1`, `mainnetEnabled: false`;
  - home, `/app` and `/app/market` in all six locales: 18 of 18 answered 200;
  - `tests/e2e/search-errors.spec.ts` against the live site (provider answers faked in the browser, no sign-in, no data
    written): **4 passed**, no retries.
- **Browser matrix on the released commit**, [50444009315](https://github.com/shahrozrzm/OZRAN/actions/runs/50444009315):
  Firefox **261 passed, 6 skipped, 0 flaky**; WebKit **285 passed, 3 skipped, 0 flaky**. Release criterion 4 holds for
  this release.
- Nothing else changed: no database write, no key or setting, no plan change, no purchase; Mainnet, Launchpad Mainnet and
  the financial features stay off.
- **Rollback target:** `4b7be67` (Cloudflare version `ea9fa59a`). A rollback needs its own owner approval.
- **7-day count restarted** from this deploy: day 0 = 2026-12-19 04:41 UTC; earliest finish about **2026-12-26 04:42
  UTC**. The daily check (04:41 UTC) now counts from here and expects build `03a8fbf942a1`.

### Token picker follow-up (2026-12-19, branch `token-picker-errors`, not merged, not deployed)

The owner asked for it on a branch, without a deploy, so the 7-day count is not affected. Full record: BUG_REGISTER,
BUG-019, "Follow-up: trade token picker".

- **Defect, reproduced locally:** in the Mainnet-only token picker, a busy provider made a pasted mint read "No market
  data for this mint" and "No tokens found"; a failed default list loaded forever.
- **Fix (691f9a8):** the translated provider error is shown instead; the default list gets an error card with a retry.
- **Tests:** 3 new; all 3 fail on the old component. Unit 770 passed; Chromium 291 passed; Firefox 264 and WebKit 288
  passed, 0 flaky (run 50463813405).
- The same commit makes the released palette test look inside the palette only (the live price ticker can list the
  same token and made it fail locally).
- **Not merged.** Merging into `main` is a deploy and restarts the count. Recommended: merge with the first
  release after the count ends (earliest 2026-12-26 04:42 UTC), or before the Mainnet phase.
- **Owner decision (2026-12-19):** wait until the count ends (about 2026-12-26), then ask for approval to merge and
  deploy it.

### Finish countdown (from the `03a8fbf` release deploy)

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|
| 0 | 2026-12-19 04:41 | Release deploy (count starts). Daily check at 04:47 (run 50445177963): OK, 0 kills of any kind in the 24 h before | **Yes.** Scheduled run started at 07:52, 5.6 h late (BUG-020): run 50462086426 passed; 64 tables, 723 rows, the same as the source; restore and decrypt checks OK | Release deploy `03a8fbf` (owner-approved), the start of the count |
| 1 | 2026-12-20 04:42 | **Yes.** Daily check (run 50582071901): OK, 0 kills of any kind in 24 h (real browsers 1,050 / 0; scheduled runs 0 of 2,305) | **Yes.** Scheduled run started at 08:08, 5.9 h late (BUG-020): run 50600064325 passed; 64 tables, 726 rows, the same as the source; restore and decrypt checks OK | **Yes.** Production branch and live build still `03a8fbf` (`03a8fbf942a1`); the last deploy run is the release (50444009247) |
| 2 | 2026-12-21 | **Not measured**: no daily run exists | **Yes.** Run 50764003244 at 08:51 passed | **Yes.** Still `03a8fbf` |
| 3 | 2026-12-22 | **No.** The database stopped answering at about 02:45 UTC (BUG-022) | **No.** Run 51015198843 failed | **Yes.** Still `03a8fbf` |

**The count ended on 2026-12-22 without passing.** The production database is out of its monthly free allowance
(BUG-022). The planned finish of 2026-12-26 is void. A new 7-day count starts at the first owner-approved deploy after the
database is back. There are now two release blockers: BUG-022 (P0) and BUG-002.

**F-4 result (daily check, 2026-12-19):** 0 killed runs on every trigger in 24 h (five-minute family 0 of 864, every
minute 0 of 1,440), against 1 of 288 before the test period. Recommendation: keep `CRON_SPLIT` on. That needs no deploy,
so the count is not affected. Details: BUG002_FINAL_REPORT §7, "24-hour result".

### Finish countdown (from the `cfd40fb` release deploy, 2026-12-23 23:07 UTC)

Earliest finish: 2026-12-30 23:07 UTC. Any deploy restarts the count.

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|
| 0 | 2026-12-24 04:41 | **Yes for this release**: 0 kills of any kind since the deploy (5.5 h). The 24 h window crosses the threshold because of the outage before it (run 51511212700) | **Not yet.** The scheduled run had not started at 04:41; the last manual run (51443428998) passed | **Yes.** Production branch and live build still `cfd40fb` (`cfd40fba4301`) |

**BUG-025 (P1), found 2026-12-24:** sign-in with the Phantom app fails on a real iPhone. The fix was
approved and deployed as `f81eb8e` on 2026-12-24 04:57 UTC. This count ended there, after 5.8 hours.

### Finish countdown (from the `f81eb8e` deploy, 2026-12-24 04:57 UTC)

Earliest finish: 2026-12-31 04:57 UTC. Any deploy restarts the count. The first row comes from the check of 2026-12-25.

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|

**Not a deploy:** commit `6d15297` on `main` (2026-12-24 09:06 UTC, approved by the owner) changed only the
uptime monitor's workflow, script and test, with `[skip ci]`. No workflow started and the live build stayed `f81eb8ec4dff`,
so the count goes on.

**Criterion 2, first scheduled backup on the new database:** run 51549284651, 2026-12-24 08:50 UTC, success, with the restore
test. Neon: the owner's console shows 0.25 CU (2026-12-24).

**Not a deploy:** commit `97fe699` on `main` (2026-12-24 09:43 UTC, approved by the owner, `[skip ci]`) makes the
uptime monitor try a lost Telegram message again (BUG-028). No deploy started; the live build stayed `f81eb8ec4dff`.

### Finish countdown (from the `d277ac3` deploy, 2026-12-24 17:32 UTC)

The owner approved the deploy of `next-release` (BUG-026, 027, 029 to 033, 035). The count from `f81eb8e` ended there,
after 12.6 hours. Earliest finish: 2026-12-31 17:32 UTC. Any deploy restarts the count. The first row comes from the check of 2026-12-25.

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|

### Finish countdown (from the `0c4dd2b` deploy, 2026-12-25 00:29 UTC)

Earliest finish: 2027-01-01 00:29 UTC. The owner approved this deploy (BUG-036, 037, 038), which ended the counts before it.

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|
| 1 | 2026-12-25 04:41 | **Yes**, 0 kills (run 51726250904); 4.2 h of this release | **Not yet**: today's run had not started; the last scheduled one (12-24 08:50) passed | **Yes**, live build `0c4dd2bd1573` |

### Finish countdown (from the `fb7fee3` deploy, 2026-12-26 03:57 UTC)

Earliest finish: 2027-01-02 03:57 UTC. The owner approved this deploy (BUG-049) and the four between it and `0c4dd2b`; each ended the count before it.

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|
| 1 | 2026-12-26 04:41 | **Yes**, 0 kills (run 51898164398); 0.7 h of this release | **Not yet**: today's run had not started; the last scheduled one (12-25 08:59) passed | **Yes**, live build `fb7fee3a98ab` |

### Finish countdown (from the `3a5a012` deploy, 2026-12-26 07:59 UTC)

Earliest finish: 2027-01-02 07:59 UTC. The owner approved this deploy (BUG-050 to 055), which ended the count from `fb7fee3` after 4.0 hours.

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|

### Finish countdown (from the `e1c04f6` deploy, 2026-12-27 01:18 UTC)

Earliest finish: 2027-01-03 01:18 UTC. The owner approved this deploy (BUG-072 to 079) and those between it and `3a5a012`; each ended the count before it.

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|
| 1 | 2026-12-27 04:41 | **Yes**, 0 browser kills (run 52058214126); 3.4 h of this release | **Not yet**: today's run had not started; the last scheduled one (12-26 08:38) passed | **Yes**, live build `e1c04f67ecaf` |

### Finish countdown (from the `8140ac6` deploy, 2026-12-27 23:24 UTC)

Earliest finish: 2027-01-03 23:24 UTC. The owner approved this deploy (BUG-140) and those between it and `e1c04f6`; each ended the count before it.

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|
| 1 | 2026-12-28 04:41 | **No by number**: 210 stopped requests, all of one scanning program (BUG-141); 0 without it (run 52226065295) | **Not yet**: today's run had not started; the last scheduled one (12-27 08:48) passed | **Yes**, live build `8140ac6f7aeb` |

Count from 2026-12-28 11:20 UTC (`e40be3b`); earliest finish 2027-01-04 11:20 UTC. The deploys of 12-28 at 05:19, 07:57 and 11:20 ended the count above.

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|
| 1 | 2026-12-29 04:41 | **Yes**, 0 stopped (run 52450726663); 26 background jobs failed at ten full hours of 12-28, no visitor (BUG-148, P3) | **Not yet**: today's run had not started; the last scheduled one (12-28 09:48) passed | **Yes**, live build `e40be3b40da9` |

Count from 2026-12-29 23:37 UTC (`860b982`); earliest finish 2027-01-05 23:37 UTC. The deploys of 12-29 ended the count above; each is listed with its reason in [PRODUCTION_MONITORING_REPORT.md](PRODUCTION_MONITORING_REPORT.md).

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|
| 1 | 2026-12-30 04:41 | **Yes**, 0 stopped, 0 failed (run 52680946429) | **Not yet**: today's run had not started; the last scheduled one (12-29 09:32) passed | **Yes**, live build `860b98215f82` |

The releases of 2026-12-30 08:20 UTC (`47d9b7a`, BUG-156) and 08:29 UTC (`6b052e5`, a logo picture) ended the count above. Count from 2026-12-30 08:29 UTC; earliest finish 2027-01-06 08:29 UTC. The scheduled backup of 12-30 (09:19, from `main`) passed with its restore test.

The releases of 2026-12-30 17:12 UTC (`87a9161`) and 17:35 UTC (`34079b3`), BUG-157 to 161, ended that count after 8 h 43 min. Count from 2026-12-30 17:35 UTC; earliest finish 2027-01-06 17:35 UTC.

| Day | Date (UTC) | Criterion 1: daily check OK? | Criterion 2: scheduled backup green, restore OK? | Criterion 6: no deploy? |
|---|---|---|---|---|
| 1 | 2026-12-31 04:41 | **Yes**, 0 stopped, 0 failed (run 52903209532) | **Yes**: the run of 12-31 09:24 passed with its restore test (written the next day) | **Yes**, live build `34079b3f77c8` |
| 2 | 2027-01-01 04:41 | **Yes**, 0 stopped, 0 failed (run 53089939823) | **Not yet**: today's run had not started; the last scheduled one (12-31 09:24) passed | **Yes**, live build `34079b3f77c8` |
