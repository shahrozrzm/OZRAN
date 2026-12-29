# Launchpad operations and recovery

This document covers how to run the bonding-curve launchpad and how to recover when something fails. The general runbook is in `OPERATIONS.md`, and incidents are covered in `INCIDENT_RESPONSE.md`.

## 1. Moving parts

| Part | Where | What it does |
|---|---|---|
| Program | `9Zi8ZDHrFXxxLzW1dYoxrgLT8dCL8FKV9TjtaLULXMW3` (Devnet) | holds all curve funds, LP locks and token locks; the source of truth |
| Upkeep cron | Worker schedule `*/5 * * * *`, which runs `POST /api/cron/curves` (key derived from `SESSION_SECRET`) | finds new curves and locks (`getProgramAccounts`, cached 5 min); catches up trades for up to 8 active curves per run; runs the migration cranker |
| Migration cranker | `src/lib/server/curve-migrator.ts` | sends the permissionless `migrate` for graduated curves, with backoff; records each attempt in `CurveMigration` (public history) |
| Indexer | `src/lib/server/curves.ts` | decodes program events from confirmed transactions into `BondingCurve`, `CurveTrade`, `TokenLockRecord` |
| Ops alerts | `src/lib/ops/alerts.ts` (Telegram / email when configured) | raised when a curve reaches MANUAL_INTERVENTION |
| Emergency switches | `/app/admin` ops tab: `launchpadNew` and `launchpadContribute` | hide the create form or the trade panel **in OZRAN's UI** |

**What the emergency switches cannot do.** They do not stop the program. Curves have no on-chain pause and no admin key, by design (`SECURITY_REVIEW.md` §1). Anyone can still trade or migrate by sending transactions directly.

**Mainnet.** The cron and the cranker skip Mainnet unless the launchpad Mainnet gate is on (`NEXT_PUBLIC_LAUNCHPAD_MAINNET`, off by default) and the program exists there. **Today the program is not deployed on Mainnet.**

## 2. Migration lifecycle

```
ACTIVE ──(threshold reached on chain)──► THRESHOLD_REACHED ──(cranker or any wallet sends migrate)──► MIGRATED
                                              │ failure
                                              ▼
                               MIGRATION_FAILED ──(retry after 1, 2, 4, 8, 16, 32 min; max 60)──► …
                                              │ after 6 failed automatic attempts
                                              ▼
                               MANUAL_INTERVENTION  (critical ops alert; the cranker stops trying)
```

- The chain decides `trading`, `graduated` and `migrated`. The other states only describe OZRAN's attempts.
- If anyone migrates the curve some other way (a user's wallet, another tool), the next sync reads `migrated` from the chain. The phase becomes `MIGRATED` whatever the earlier attempts were.

### Optional: the crank key

`CURVE_CRANK_KEY` is a secret on the Worker. It holds a base58 or JSON secret key of a **separate, low-value** wallet.

- It only pays transaction fees, about 0.00001 SOL per migration plus priority fees if any.
- The pool-creation cost comes from the curve's own migration reserve.
- **Without the key**, the cranker records nothing and does nothing. Migration then happens when someone presses "Complete migration" on the curve page with their own wallet.
- **Status:** not configured on production. Setting it requires owner action.
- **Mainnet:** use a fresh key holding only a small amount of SOL, after owner approval.

## 3. Recovery procedures

### A curve is in MANUAL_INTERVENTION

1. Read the last error. Use the curve page's migration history, or the `CurveMigration` rows, or the alert text.
2. Common causes:

   | Cause | Fix |
   |---|---|
   | RPC rate limit or timeout | wait; then step 3 |
   | cranker wallet empty | top up the crank key with a small amount, then step 3 |
   | Raydium AMM config changed or closed (`WrongAmm` / CPI error) | the curve's AMM config is fixed in its account. If Raydium closed it, the program needs a change → owner decision and a review. Funds stay in the curve vault meanwhile; no one can take them. |
   | Not a migration problem (`NotGraduated`, `AlreadyMigrated`) | run a sync from the curve page; the phase corrects itself from the chain |

3. To retry:
   - **Option a.** Press "Complete migration" on the curve page with any wallet. It is permissionless; the wallet pays only the network fee.
   - **Option b.** Admin → Tokens and launches → "Retry migration" (`admin.launches.manage`, with a reason; audited). It sets the
     attempts back to zero and the next scheduled run tries again. The job still checks the chain and the network gates.

### The indexer missed trades

- `syncCurve` pages through signatures from `lastSignature`.
- To rebuild one curve, set `lastSignature = NULL` on its row. The next cron run re-reads its full history.
- Events are deduplicated by signature and event index.

### Hiding a curve (illegal content, impersonation)

- Admin → Tokens and launches → "Hide" (`admin.launches.manage`, with a reason; audited). "Show again" undoes it.
- The scheduled job stops collecting trades of a hidden curve and continues when it is shown again. Its migration still runs.
- The curve stays reachable by direct address, because the chain is public.
- Hiding does not affect funds.

### Rate limits trip for real users

- The limits are per IP and per minute (`LAUNCH_ANALYTICS.md` §3), kept in the shared Postgres store.
- They reset each minute. Raising one is a code change in the route.

## 4. Database migration and rollback

| | |
|---|---|
| Migration | `prisma/migrations/20261212030000_bonding_curves` |
| What it does | **additive only**: a new enum `CurvePhase`; new tables `BondingCurve`, `CurveTrade`, `CurveMigration`, `TokenLockRecord`, `SponsoredPlacement`; one nullable column `Project.disclosures` |
| Existing data | no existing column changed or dropped |
| Apply | `npx prisma migrate deploy` (the deploy workflow runs it) |
| Roll back the app | redeploy the previous Worker version. The extra tables are ignored by older code. |
| Roll back the schema (only if really needed) | drop the five new tables, the enum and `Project.disclosures`. All this data can be rebuilt from the chain by the indexer, except review notes in `Project.disclosures`. Take a backup first. |
| Backups | see `OPERATIONS.md` (Neon point-in-time restore) |

## 5. Program upgrades

- **Devnet:** the "Launchpad program (Devnet)" workflow does the following:
  - builds and tests;
  - deploys with the Devnet deployer key;
  - checks that the deployed program equals the build;
  - closes leftover buffers;
  - removes the key from the runner.

  The latest run was [48988345609](https://github.com/shahrozrzm/OZRAN/actions/runs/48988345609), with hash `58341193…dc13`.
- **Mainnet:** the "Launchpad program (Mainnet)" workflow exists but **must not be run without owner approval**. It needs the owner's funded deployer and should hand the upgrade authority to the Squads 2-of-3 multisig.
- **Account layout:** a program upgrade must keep the `Curve` and `TokenLock` layouts. The `layout` test fails if a field moves.

## 6. Administrator access and the site itself

### An administrator lost the phone with the authenticator app

1. They enter one of their eight recovery codes in place of the 6 digits, then turn the second factor off and set it up again.
2. No recovery code left: a Super Admin opens Admin → Users → the person → "Remove it (lost phone)". First confirm in person
   or by voice that it is really them.
3. The only Super Admin lost both: delete the row in the production database. This needs the owner's approval and a record of it:

   ```sql
   DELETE FROM "AdminSecondFactor" WHERE "userId" = '<user id>';
   ```

### `SESSION_SECRET` is changed

Stored authenticator secrets can no longer be read, so app codes stop working. **Recovery codes still work**: each administrator
signs in with one, turns the second factor off and sets it up again. Before a planned change, turn it off first.
Users stay signed in, because sessions are stored as hashes that do not depend on this secret. The scheduled jobs use a key
derived from it, so set the new value for the Worker and the schedule together. Every developer webhook gets a new signing
secret too (`DEVELOPER_API.md`).

### A deployment fails or the new version is broken

1. A failed deployment leaves the previous version live. Read the workflow log first.
2. Broken but deployed: roll back the Worker to the previous version (owner approval, `DEPLOYMENT.md`). All migrations since
   `03a8fbf` only add tables, so the older code keeps working.

### A migration fails

`prisma migrate deploy` stops and the Worker is not deployed. Take a backup, read the error, correct the cause, then mark the
migration with `npx prisma migrate resolve`. Never edit a migration that has already run in production.

### Data is damaged or deleted

1. Stop writing: use the emergency switches.
2. Within 6 hours: restore a Neon branch to a time before the damage and compare.
3. Later: use the newest encrypted daily backup (`OPERATIONS.md` section 3). Everything after that backup is lost, except what the
   indexer can read again from the chain.

## 7. Monitoring

- The existing monitor (`src/lib/ops/monitor.ts`) checks that the program account exists. The ops alert for MANUAL_INTERVENTION is described above.
- The test treasury on Devnet must hold the rent minimum, or platform fees stay in the curve vault and go to the creator (`SECURITY_REVIEW.md` LP-3). On Mainnet, check the OZRAN fee treasury balance before enabling the launchpad.
