# Letting the database sleep (BUG-022)

Status: **deployed on 2026-12-23 at 21:33 UTC (`50440c6`)**, with the `DB_WAKE` store bound. Its effect on the real
compute hours is not measured yet.

Numbering: the commit d76bbce calls this BUG-021. That number was already taken by the wallet balance retry; the register uses BUG-022.

## 1. The outage

| Time (UTC) | Fact | Evidence |
|---|---|---|
| 2026-12-22 about 02:45 | The production database starts refusing every query: code 53000, "Your account or project has exceeded the quota" | `/api/status`; scheduled-job logs (runs 51354457105, 51355794384) |
| 12-22 02:56 onwards | The uptime monitor fails | GitHub Actions, "Uptime monitor" |
| 12-22 and 12-23 | The nightly backups fail | runs 51015198843 and 51290066122, issue 1 |
| 12-21 08:51 | Last successful backup | run 50764003244 |

What stopped: sign-in, profiles, alerts, notifications, uploads, support, admin and everything else that is stored.
What kept working: public pages, market data, search, quotes. No on-chain funds depend on this database.

**Cause.** The Neon Free plan includes 100 CU-hours per project per month and suspends a database after 5 minutes without
queries ([plans](https://neon.com/docs/introduction/plans), [limits](https://neon.com/faqs/free-plan-limits-and-quotas)).
At the smallest size (0.25 CU) that is 400 hours; a month has 744. The scheduled jobs queried it every minute, so it never
slept. In the last 96 hours all 3,618 successful copy-automation runs found 0 automations and all webhook runs found 0
due deliveries: the allowance was spent on empty checks.

**Not confirmed from here:** the exact usage figure, the compute size and the reset date. They are in the Neon console.

## 2. The fix

- `src/lib/server/db-wake.ts`: each trigger works in a short slot every 30 minutes (minutes 0-2 and 30-32). In between it
  runs only while there is a reason: a user changed something in the last 15 minutes, or a copy automation is on.
- The reason is stored in Workers KV (binding `DB_WAKE`, free), which costs no database time. The deploy workflow creates
  the namespace once. Without it the site works and the jobs keep to the slots.
- Automations may keep the database awake for at most 120 hours a month in total, then run every 30 minutes until the
  next month. Without this limit one automation could take the whole site down again.
- `src/lib/client/activity.ts`: an open tab stops refreshing after 15 minutes without input and resumes at the next one.
- When the database is unreachable, API routes answer 503 `DATABASE_UNAVAILABLE` with a clear, translated message.
  `/api/status` names the kind of failure without quoting the database error.

Simulated month (`tests/unit/db-wake.test.ts`), hours awake out of the 400 available at 0.25 CU:

| Case | Limit the test enforces |
|---|---|
| No users | under 200 |
| One automation on all month | under 340 |
| Before the fix | 744 (always awake) |

Visits come on top of this. The simulation assumes that the database sleeps 5 minutes after the last query. **Still to
measure after a deploy:** whether idle Hyperdrive connections delay that (Neon console, "Compute" graph).

## 3. What gets slower

| Function | Before | Now, when nobody is using the site |
|---|---|---|
| Price alerts, wallet alerts, take-profit and stop-loss alerts | 5 min | up to 30 min |
| Recovery of a token whose page was closed after signing | about 10 min | usually within 40 min (a submit counts as a change, so normally sooner) |
| Webhook retries | 1 min | up to 30 min |
| Copy automations | 1 min | 1 min until the monthly limit; the first signals after switching on are covered by the change itself |

Minute-level work around the clock needs a paid database.

## 4. Recovery options (the owner chose B on 2026-12-23)

| Option | Data | Cost | Needs |
|---|---|---|---|
| A. Wait for the monthly reset, then deploy this fix the same day | all kept | 0 | the reset date from the Neon console |
| B. New free Neon project, restore the backup of 12-21 08:51 | changes between then and the outage are missing until the old database wakes | 0 | the owner enters the new connection string in GitHub and Cloudflare |
| C. Neon usage-based plan | all kept | about $0.106 per CU-hour | a purchase, which the owner has declined so far |

The deploy itself needs a working database: its migration step and its smoke test both use it.
In every case, set the maximum compute size to 0.25 CU in the Neon console; a larger size uses the allowance faster.

## 5. The recovery on 2026-12-23

| Step | Result | Evidence |
|---|---|---|
| The owner created a new Neon project and put its address in `PRODUCTION_DATABASE_URL` | Postgres 18, empty | run 51440030116 |
| Restore of the 12-21 08:51 UTC backup | 64 tables and 737 rows, the same totals as the backup | [run 51440030116](https://github.com/shahrozrzm/OZRAN/actions/runs/51440030116) |
| Hyperdrive pointed at the new project, with the owner's approval | the live site reached the database on the first check | [run 51440314355](https://github.com/shahrozrzm/OZRAN/actions/runs/51440314355) |
| New backup with restore test | 64 tables, 742 rows: the live site is writing again | [run 51440559639](https://github.com/shahrozrzm/OZRAN/actions/runs/51440559639) |

The recovery changed no application code. The sleep fix was deployed the same day, at 21:33 UTC.

**Open:** changes made between 12-21 08:51 and 12-22 about 02:45 UTC exist only in the old project. When it wakes in its next
billing period they can be compared and, with the owner's approval, copied over. Do not delete the old project before that.

**2026-12-24, the owner's console:** 0.25 CU, active. "Started a few seconds ago" at 08:52 UTC (the nightly backup ran at 08:50)
and "an hour ago" at 09:50 UTC, while the owner was using the site. This does not show yet whether the database sleeps when
nobody is there: that needs the state IDLE between two slots, or the compute hours of a full day.
