# Master overhaul: project status

Updated 2026-12-23. Branch `claude/master-overhaul`. Read this first when continuing the work.

## State

| | |
|---|---|
| Implemented | Yes, on the branch |
| Tested | Yes, locally and in CI browsers; results in `MASTER_REPORT.md` section 7 |
| Deployed | **No.** Production is still `03a8fbf` |
| Independently verified | **No** |
| Production database | **Down since 2026-12-22 about 02:45 UTC** (BUG-022) |
| Mainnet | Off |

## Completed

1. Database sleep fix (BUG-022).
2. OZRAN Token Hub, community page, announcements, official links, sharing data.
3. French; notifications and e-mails in the reader's language.
4. Support role; 12 h sign-in rule for every admin change.
5. Roadmap categories and history; settings; display currency; lighter fonts.
6. Phone fixes: sign-in page, logo, first text, trade page.
7. Route check, feature decisions, technology and font evaluation, priority matrix, final report.
8. Interface redesign (prompt sections 6, 11, 14, 23, 24, 37): trading terminal, dashboard, grouped navigation, settings,
   admin, roadmap, support, documentation, My tokens. See `MASTER_REPORT.md` section 12.

## Current task

None. The work waits for the owner's decisions below.

## Next exact actions

1. **Owner:** choose the database recovery (`DATABASE_SLEEP.md` section 4). In the Neon console, read the reset date and set
   the maximum compute size to 0.25 CU.
2. **Owner:** approve the deploy of `claude/master-overhaul`. It includes the token picker fix (`691f9a8`).
3. Deploy, only after both. The migration `20261223143408_announcements` runs by itself. The Cloudflare token needs
   permission to edit Workers KV; without it the site works and jobs keep to their 30-minute slots.
4. After the deploy: run a backup by hand and check its restore test; check sign-in and `/ozran`; compare the database's
   awake time in the Neon console after 24 hours; start the new 7-day count.
5. Then the items in the priority matrix (`MASTER_REPORT.md` section 9).

## Known issues

- See `MASTER_REPORT.md` sections 9 and 11, and `REMAINING_ISSUES.md`.
- `/faq` and other lists written by admins show a change after up to one minute (shared cache).

## Decisions made during the work

| Decision | Reason |
|---|---|
| Roadmap statuses change only in reviewed commits, not in the admin page | A status needs evidence; one click could make a false claim |
| The token's address, checks and tokenomics cannot be edited by an admin | On-chain facts must come from the chain |
| A sign-in within 12 h in place of a second factor | Admins sign in with a wallet signature; a hardware wallet is the stronger step |
| No WebSockets, no `web3.js` 3.x now | `TECHNOLOGY_EVALUATION.md` |

## Rules that stay in force

No deploy, purchase, Mainnet action, or change to the production database, keys or financial settings without the owner's
explicit approval. Each approval is for one time.
