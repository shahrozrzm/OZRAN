# Production monitoring report

The seven-day observation. One row per day, only from logs and runs that anyone with access to the repository can open.

## The count

| Point | Value |
|---|---|
| Release observed | `6c57a80` (build `6c57a80bc6fe`), approved by the owner |
| Start | 2026-12-26 15:03 UTC (18:33 in Iran) |
| Earliest end | 2027-01-02 15:03 UTC (18:33 in Iran, 12 Dey) |
| Why it started again | The owner approved the release that prepares the site for a launch on pump.fun, with BUG-056, 058 (P1) and 059, after being told that it starts the count again, 7 hours into the count on `3a5a012`. Before that: The owner approved the release of BUG-050 to 055, after being told that it starts the count again, 4 hours into the count on `fb7fee3`. The gravest is P2: the owner's exception to the P0/P1 rule. Before that: the owner reported BUG-049 (P2) on the live site, asked for its correction and for the release, 3.6 hours into the count on `3f7084e`; an exception to the P0/P1 rule. Before that: the owner approved the release of the corrections BUG-034, BUG-042 to 048, S-5, S-6, UX-1, TG-2 and a part of M-5, after being told that it starts the count again, 8 hours into the count on `9a93155`. The gravest are P2: the owner's exception to the P0/P1 rule. Before that: The owner asked for the audit's code corrections to be made and published (CR-05 to CR-15, 18, 21 to 23), 5 hours into the count on `43bb656`. Below P1: the owner's exception to the P0/P1 rule. Before that: the owner asked for a deploy when the commercial audit was finished, 2 hours into the count on `6e5b1c3`. It brought the second safeguard of BUG-041 and documents; no visitor function changed. Before that: the owner approved the sign-in from the iPhone home-screen app (BUG-039) and BUG-040, 8 hours into the count on `0c4dd2b`. Before that: the owner approved the correction of BUG-036, 037 and 038, 7 hours into the count on `d277ac3`. BUG-036 is P2, so this was the owner's exception to the P0/P1 rule |
| What starts it again | Any deploy, or a P0/P1 fault. The reason is written in the log below |
| Rule | No deploy in these days without the owner's explicit approval |

## Daily log

| Day (UTC) | Site and database | Error 1102 | Server errors | Backup | Uptime checks | Telegram | Wallets | Verdict |
|---|---|---|---|---|---|---|---|---|
| 2026-12-24, before the count (24 h to 21:56, earlier releases) | Up at every check; database 55 ms | 0 of 1,336 browser requests, 0 of 550 tool requests, 0 of 2,304 jobs | Market 18 of 169 (BUG-019); `/api/me/summary` 2 of 10, `/api/notifications` 1 of 36 (BUG-036) | Scheduled 08:50 passed; manual 22:40 passed, 68 tables, 778 rows | 4 scheduled, all passed (02:29, 09:17, 16:38, 21:41) | Uptime monitor: messages confirmed by the owner. The site's own channel: set, not tested | One real iPhone sign-in with Phantom at 05:52, on the release before | No stop condition met. Two known faults seen |
| 2026-12-25 04:41, day 1 of 7 (24 h window; the release is 4.2 h old) | Up; database 29 ms; build `0c4dd2bd1573` | 0 of 1,070 browser requests, 0 of 519 tool requests, 0 of 2,304 jobs | **New release: none.** Before it, in the same window: market 14 of 150 (BUG-019), `/api/me/summary` 1 of 11, `/api/notifications` 1 of 36 (BUG-036) | Today's scheduled run not started yet (GitHub delay, BUG-020). Last: scheduled 12-24 08:50 and manual 22:40, both restored | 1 scheduled since the deploy (01:56), passed | No failed check, so no message | **One iPhone: Phantom connected, sign-in did not go on (BUG-039)** | Criteria met so far; one new P2 |
| 2026-12-26 04:41, day 1 of 7 (24 h window over six releases; the present one is 0.7 h old) | Up; database 39 ms; build `fb7fee3a98ab` | 0 of 359 browser requests, 0 of 486 tool requests, 0 of 2,304 jobs | No address answered 500, in 553 API requests read. Market 6 of 151 answered 502 (4.0 %; 9.3 % the day before; BUG-019), none on `3f7084e` or `fb7fee3` | Today's scheduled run not started yet (GitHub delay, BUG-020). Last: scheduled 12-25 08:59 and manual 15:35, both restored | 4 scheduled in the window, all passed | Messages of the site, the backup and the monitor confirmed by the owner on 12-25 | One iPhone signed in through Phantom at 03:04 on `3f7084e`; BUG-049 seen there, corrected at 03:57 | No stop condition met. No signed-in visit to the present release yet |

Sources of the row of 12-26: runs 51898164398, 51898172160, 51898179833, 51898187303. Visitors: 7 network addresses, 8 visits, our own tests among them.
First privacy clean-up at 03:31 UTC: ran and was logged once, not stopped (782 ms CPU), no failure line; no "fee scan failed" either. Monitor job: 365 ms CPU at the middle, before the fee scan 322 to 350.
Files of earlier releases asked for: 35 (404), at 08:25 and 12:46 on 12-25, in the Phantom app only; none after (BUG-041). Balance reads through `/api/rpc`: no 5xx; refusals with 429 are not listed by these reports.

Sources of the row of 12-25: runs 51726250904, 51726259399, 51726268097 (24 h), 51726398344 and 51726609692 (5 h, new release only).
Visitors: 16 network addresses in 24 h, our own tests among them; one real visitor since the deploy.
Sources of the first row: runs 51673949589 (requests and stops), 51673955621 (errors by address), 51673961791 (live diagnostics),
51549284651 and 51679947747 (backups).

## Events in the count

| Time (UTC) | Event | Effect on the count |
|---|---|---|
| 2026-12-24 17:32 | Deploy of `d277ac3` | Count starts |
| 2026-12-24 22:00 | BUG-036 confirmed on the live site: signed-in requests fail in groups. P2; not caused by this release | None. A correction waits for the owner's decision; deploying it starts the count again |
| 2026-12-25 00:29 | Deploy of `0c4dd2b` (run 51693079924), owner's approval. No database change. Live check: build, database, all services, 6 pages, 4 closed addresses in order | **Count starts again**, day 1 |
| 2026-12-25 03:31 | First real visit to the release, an iPhone: five signed-in requests in the same second, all answered 200 (BUG-036: a good first sign, too few to call it proven). Then a Phantom sign-in that stopped after the connection: BUG-039 | None: P2, no deploy |
| 2026-12-25 08:15 | The owner approved the release with BUG-039 (sign-in from the iPhone home-screen app) and BUG-040, after being told that it starts the count again. Both are below P1: the owner's exception to the P0/P1 rule | **The count on `0c4dd2b` ends at 7.8 h, without a failed criterion. A new one started at 08:22 with `6e5b1c3`** (deploy run 51753334400, live checks passed, no migration) |
| 2026-12-25 08:59 | Scheduled backup, the first one with the script of BUG-037 (run 51759232628): 68 tables, 795 rows, restored and decrypted as a test | None: as planned |
| 2026-12-25 10:26 | The release run stopped before it did anything: a registry refused the test database's image ("Data limit exceeded", the same refusal as in BUG-037). The live site stayed on `6e5b1c3`, without a break. The same run, started again, passed | None |
| 2026-12-25 10:36 | Deploy of `43bb656` (run 51770311118, second attempt; Cloudflare version 13f8cbb5), on the owner's instruction to deploy when the audit is done. Below P1: the owner's exception to the P0/P1 rule. No migration, no setting changed. Live check: build, database, all services, 5 pages, 4 closed addresses, sign-in window, 0 script errors | **The count on `6e5b1c3` ends at 2.2 h, without a failed criterion. A new one starts, day 1** |
| 2026-12-25 11:02 | Browser tests of the release complete (run 51770311153): Firefox engine 339 passed, Safari engine 371 passed, 0 failed. The first Safari run had been cut off by its own test server (TEST-2), so it was repeated | None: tests only, the live site was not touched |
| 2026-12-25 15:35 | Backup before the release (run 51808019468): 68 tables, 785 rows, restored and decrypted as a test | None |
| 2026-12-25 15:54 | Deploy of `9a93155` (run 51809530167, Cloudflare version cabb5cff), the corrections of the commercial audit. **Database changed, additions only** (migration `20261225150000_receipts_refunds_reports`, rollback written in its head); the release before runs on the new schema unchanged. No setting changed, Mainnet off, no Mainnet service open. Tests of the same commit: 989 unit and database tests passed, 1 skipped; browser tests Chromium 393, Firefox 349, Safari engine 380 passed, 0 failed (one Safari test, `sale-room`, passed at its second try). Live check: build, database, all services, 9 pages, closed addresses, sign-in window, price page, 0 script errors | **The count on `43bb656` ends at 5.3 h, without a failed criterion. A new one starts, day 1** |
| 2026-12-26 00:23 | Deploy of `3f7084e` (run 51869605725, Cloudflare version 06e5ba65), owner's approval. No migration, no setting of the live site changed, Mainnet off. The address `ozran.ir` is not part of it. Tests of the same code: 1027 unit and database tests passed, 1 skipped; Chromium 398 passed. Firefox 354 and the Safari engine 386 passed, 0 failed, none at a second try (run 51869605709, ended 00:43). Live check: build, database, all services, 9 pages, closed addresses, the sign-in window and the address in the sign-in message, 4 pages at 320 px, 0 script errors | **The count on `9a93155` ends at 8.5 h, without a failed criterion seen. A new one starts, day 1** |
| 2026-12-26 03:57 | Deploy of `fb7fee3` (run 51892700740, Cloudflare version 86673576), asked for by the owner: BUG-049. No migration, no setting changed, Mainnet off. Tests of the same code: 1027 unit and database tests passed, 1 skipped; Chromium 408, Firefox 364 and the Safari engine 396 passed, 0 failed (run 51889683634, before the deploy; the same again on the live commit, run 51892700793). Live check: build, database, all services, 9 pages, closed addresses, sign-in window and message, 4 pages at 320 px, 0 script errors of the site. BUG-049 itself was not checked signed in on the live site | **The count on `3f7084e` ends at 3.6 h, without a failed criterion seen. A new one starts, day 1** |
| 2026-12-26 07:59 | Deploy of `3a5a012` (run 51917812976, Cloudflare version a7b2b05b), owner's approval: BUG-050 to 055. No migration, no setting changed, Mainnet off. The address `ozran.ir` is not part of it. Tests of the same code: 1050 unit and database tests passed, 1 skipped; Chromium 415; run 51910059463: Safari engine 403, Firefox 370 and 1 more at its second try. On the live commit (run 51917812996): Firefox 371 passed at the first try; the Safari engine 402 passed, 12 skipped, 1 more at its second try (`pwa.spec.ts`, the language of a link). Live check: build, database, all services, 16 pages, closed addresses, sign-in window and message, 4 pages at 320 px, 0 script errors of the site. The corrections were not checked signed in on the live site. Seen in the check and older than this release: BUG-056, two of nine sales without a grade; corrected on `claude/sales-list-fix`, not deployed | **The count on `fb7fee3` ends at 4.0 h, without a failed criterion seen. A new one starts, day 1** |
| 2026-12-26 15:03 | Deploy of `6c57a80` (run 51964179091, Cloudflare version 9c6ed200), owner's approval: pump.fun part of `/ozran`, roadmap item for the token launch, BUG-056, BUG-058, BUG-059. No migration, no setting changed, Mainnet off, no token address set. Two earlier attempts on `254af0f` (run 51963503471) stopped before anything was published: the download of the test database was refused, then a test that only passes where other data is present failed; the test was corrected, the application code is the same. Tests: 1064 unit and database tests passed, 1 skipped, on an empty database; Chromium: 416 passed and 1 failed in the full run (home page highlights of the roadmap), corrected and its file repeated with two others (25 passed); 89 on a local Worker build; run 51961046387: Firefox 373, Safari engine 404 passed, 0 failed, one of Safari's at its second try (`ops.spec.ts`, connection to the test server lost). Live check: build, database, `/ozran` in 7 languages on a phone screen, roadmap, home page, 0 script errors. Not checked live: a vault transfer, the copy button on a real phone | **The count on `3a5a012` ends at 7.1 h, without a failed criterion. A new one starts, day 1** |

## How each point is measured

| Point | Source | Stop condition |
|---|---|---|
| Uptime | `uptime-monitor.yml`, and a daily look at `/api/health` and `/api/status` | Two failed checks in a row, or a failed daily check that repeats |
| Error 1102 | `production-analytics.yml` mode `coldstart` | Over 1 % of browser requests, or 3 stopped runs of one background job in a row |
| Other server errors | The same, mode `market` and the list of errors by address | A new kind of 500, or a growing share |
| Database | `/api/status`; compute hours only in the owner's Neon console | Down, or the month's projection over 80 % of the allowance |
| Backups | `db-backup.yml` | A day without a restored backup |
| Telegram | A real message seen by the owner | A failed check without a message |
| Wallets | Sign-in results in the logs, mode `signin`; reports of testers | A failure that repeats |

## Limits of this monitoring

- GitHub starts only 3 to 4 of the 96 planned checks a day (BUG-020). A short outage can pass unseen by the uptime check. The daily log
  reading does see it afterwards, as far as Cloudflare kept the requests.
- Traffic is very low (about 24 network addresses a day, our own checks among them). Seven quiet days show stability for a
  small group, **not** for a public launch.
- Compute hours of the database cannot be read from here.
