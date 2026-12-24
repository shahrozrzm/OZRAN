# Master overhaul: project status

Updated 2026-12-24. Read this first when continuing the work, then `FINAL_RELEASE_VERIFICATION.md` and
`PRODUCTION_READINESS.md`.

## State

| | |
|---|---|
| Implemented | Yes |
| Tested | Yes, locally and in CI browsers; results in `MASTER_REPORT.md` section 7 |
| Deployed | **LIVE**: `f81eb8e` since 2026-12-24 04:57 UTC, approved by the owner. IN DEVELOPMENT: `claude/next-release` |
| Independently verified | **No** |
| Production database | Works since 2026-12-23 about 21:18 UTC, in a new Neon project (BUG-022, `DATABASE_SLEEP.md` section 5) |
| Mainnet | MAINNET DISABLED |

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
9. The rest of the prompt, after a second section-by-section comparison: roadmap management, authenticator app for
   administrators, token page settings, configuration view, abuse signals, project wallets, project news, chain facts on token
   pages, three guides, offline notice, page trail, faster trade page. See `MASTER_REPORT.md` section 13.

10. Page weight, foreign key indexes, staging prepared, unused code removed, documentation list. See `MASTER_REPORT.md`
    section 14.

## Current task

Watching the live release. The 7-day count started again on 2026-12-24 at 04:57 UTC; earliest finish 2026-12-31 04:57 UTC.
No deploy before that, except an approved P0 or P1 fix.

## Next exact actions

1. Done 2026-12-24: the new Neon project has 0.25 CU. **Owner:** keep the old project: it holds the changes made between the
   backup and the outage.
2. Done 2026-12-24: sign-in with a real wallet (iPhone, Phantom). **Owner:** sign in with the administrator wallet, turn on
   the authenticator app (Admin → Admin sign-in) and keep the recovery codes on paper.
3. **Owner:** after 24 hours, read the compute hours used in the new Neon project. This is the first real proof of the sleep fix.
4. Daily check: error 1102 in real browsers on the new release. Its limit is 1 %.
5. **Owner:** confirm the Telegram test messages, and approve the corrected monitor (BUG-028).
6. **Owner, optional:** create staging (`STAGING.md`).
7. Then the items in the priority matrix (`MASTER_REPORT.md` section 9).

## Known issues

- See `MASTER_REPORT.md` sections 9 and 11, and `REMAINING_ISSUES.md`.
- `/faq` and other lists written by admins show a change after up to one minute (shared cache).

## Decisions made during the work

| Decision | Reason |
|---|---|
| Roadmap statuses can change in the admin page, with a public reason and link; the texts change only in commits | The prompt asks for it; the rules stop an unproven "completed" and anything that holds funds before the audit |
| The token's address, checks and tokenomics cannot be edited by an admin | On-chain facts must come from the chain |
| The authenticator app is optional | Forcing it could lock out the only administrator; the owner decides |
| Official wallets are named in code, not in the admin page | An address for money must pass review |
| No WebSockets, no `web3.js` 3.x now | `TECHNOLOGY_EVALUATION.md` |

## Rules that stay in force

No deploy, purchase, Mainnet action, or change to the production database, keys or financial settings without the owner's
explicit approval. Each approval is for one time.
