# Production monitoring report

The seven-day observation. One row per day, only from logs and runs that anyone with access to the repository can open.

## The count

| Point | Value |
|---|---|
| Release observed | `0c4dd2b` (build `0c4dd2bd1573`), approved by the owner |
| Start | 2026-12-25 00:29 UTC (03:59 in Iran) |
| Earliest end | 2027-01-01 00:29 UTC (03:59 in Iran, 11 Dey) |
| Why it started again | The owner approved the correction of BUG-036, 037 and 038, 7 hours into the count on `d277ac3`. BUG-036 is P2, so this was the owner's exception to the P0/P1 rule |
| What starts it again | Any deploy, or a P0/P1 fault. The reason is written in the log below |
| Rule | No deploy in these days without the owner's explicit approval |

## Daily log

| Day (UTC) | Site and database | Error 1102 | Server errors | Backup | Uptime checks | Telegram | Wallets | Verdict |
|---|---|---|---|---|---|---|---|---|
| 2026-12-24, before the count (24 h to 21:56, earlier releases) | Up at every check; database 55 ms | 0 of 1,336 browser requests, 0 of 550 tool requests, 0 of 2,304 jobs | Market 18 of 169 (BUG-019); `/api/me/summary` 2 of 10, `/api/notifications` 1 of 36 (BUG-036) | Scheduled 08:50 passed; manual 22:40 passed, 68 tables, 778 rows | 4 scheduled, all passed (02:29, 09:17, 16:38, 21:41) | Uptime monitor: messages confirmed by the owner. The site's own channel: set, not tested | One real iPhone sign-in with Phantom at 05:52, on the release before | No stop condition met. Two known faults seen |

Sources of the first row: runs 51673949589 (requests and stops), 51673955621 (errors by address), 51673961791 (live diagnostics),
51549284651 and 51679947747 (backups).

## Events in the count

| Time (UTC) | Event | Effect on the count |
|---|---|---|
| 2026-12-24 17:32 | Deploy of `d277ac3` | Count starts |
| 2026-12-24 22:00 | BUG-036 confirmed on the live site: signed-in requests fail in groups. P2; not caused by this release | None. A correction waits for the owner's decision; deploying it starts the count again |
| 2026-12-25 00:29 | Deploy of `0c4dd2b` (run 51693079924), owner's approval. No database change. Live check: build, database, all services, 6 pages, 4 closed addresses in order | **Count starts again**, day 1 |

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
