# Backup and recovery

| Layer | What | State |
|---|---|---|
| Neon built-in | Point-in-time restore window of the plan (Free plan: 6 hours) | Rehearsed 2026-12-12 into a separate branch: works |
| Daily off-site dump | `db-backup.yml` 02:17 UTC: `pg_dump` in a READ ONLY session, encrypted with `BACKUP_PASSPHRASE`, stored as a workflow artifact, then **restored into a scratch Postgres on the runner** and row counts compared | **Works since 2026-12-17**, restore test included. Failed on 12-22 and 12-23 while the database was down (BUG-022); a manual run passed on 2026-12-23 at 21:34 UTC. The first scheduled run on the new database is still to come |
| Chain data | Curves, locks, trades | Rebuildable from the chain by the indexer |
| Code and programs | Git, verifiable builds | Available |

## Restore procedure
Full steps: [../OPERATIONS.md](../OPERATIONS.md) §3. Summary: download the artifact, decrypt with the passphrase, `pg_restore` into a new Neon branch, point `DATABASE_URL` at it after checking row counts, keep the old branch until verified.

## Recovery objectives (targets, not measured)
- RPO: 24 h with the daily dump; 6 h or less with Neon PITR.
- RTO: about 1 h (new branch + secret change + redeploy).
