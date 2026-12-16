# Backup and recovery

| Layer | What | State |
|---|---|---|
| Neon built-in | Point-in-time restore window of the plan (Free plan: 6 hours) | Available; not rehearsed |
| Daily off-site dump | `db-backup.yml` 02:17 UTC: `pg_dump` in a READ ONLY session, encrypted with `BACKUP_PASSPHRASE`, stored as a workflow artifact, then **restored into a scratch Postgres on the runner** and row counts compared | **Blocked:** the secrets `PRODUCTION_DATABASE_URL` and `BACKUP_PASSPHRASE` are not set, so every scheduled run fails. A restore of real data is therefore unproven |
| Chain data | Curves, locks, trades | Rebuildable from the chain by the indexer |
| Code and programs | Git, verifiable builds | Available |

## Owner action to unblock
GitHub → repository → Settings → Secrets and variables → Actions → add `PRODUCTION_DATABASE_URL` (Neon connection string, ideally a read-only role) and `BACKUP_PASSPHRASE` (long random text kept in a password manager). Then run "Database backup" manually and check the "restore test" step passes.

## Restore procedure
Full steps: [../OPERATIONS.md](../OPERATIONS.md) §3. Summary: download the artifact, decrypt with the passphrase, `pg_restore` into a new Neon branch, point `DATABASE_URL` at it after checking row counts, keep the old branch until verified.

## Recovery objectives (targets, not measured)
- RPO: 24 h with the daily dump; 6 h or less with Neon PITR.
- RTO: about 1 h (new branch + secret change + redeploy).
