#!/usr/bin/env bash
# Puts an encrypted daily backup into a new, EMPTY database (used by .github/workflows/db-backup.yml, mode "restore").
#
#   1. Check the file's SHA-256 and decrypt it with BACKUP_PASSPHRASE.
#   2. Stop if TARGET_URL already holds any table: this script can never overwrite a database.
#   3. Restore everything in one transaction, or nothing.
#   4. Compare the number of tables and rows with what the backup run reported (EXPECT_TABLES, EXPECT_ROWS).
#
# Output holds totals only: no rows, no connection strings, no passphrase.
set -euo pipefail

: "${TARGET_URL:?TARGET_URL is required}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is required}"
: "${BACKUP_DIR:?BACKUP_DIR is required}"
: "${EXPECT_TABLES:?EXPECT_TABLES is required}"
: "${EXPECT_ROWS:?EXPECT_ROWS is required}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
q() { psql "$TARGET_URL" -X -Atq -v ON_ERROR_STOP=1 -c "$1"; }
user_tables="FROM pg_tables WHERE schemaname = 'public'"

echo "== 1. backup file"
(cd "$BACKUP_DIR" && sha256sum --check --quiet SHA256SUMS)
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$BACKUP_DIR"/*.dump.gpg 3<<< "$BACKUP_PASSPHRASE" > "$work/ozran.dump"
echo "checksum and decryption OK"

echo "== 2. the target must be empty"
found=$(q "SELECT count(*) $user_tables")
if [ "$found" != 0 ]; then
  echo "STOP: the target database already has $found tables. Nothing was changed." >&2
  exit 1
fi

echo "== 3. restore"
# --clean --if-exists as in the daily restore test, so this is the command that is proven every day.
pg_restore --dbname="$TARGET_URL" --no-owner --no-privileges --clean --if-exists --single-transaction --exit-on-error "$work/ozran.dump"

echo "== 4. compare"
tables=$(q "SELECT count(*) $user_tables")
counts=$(q "SELECT string_agg(format('SELECT count(*) AS n FROM %I.%I', schemaname, tablename), ' UNION ALL ') $user_tables")
rows=$(q "SELECT sum(n) FROM ($counts) t")
echo "tables: $tables (expected $EXPECT_TABLES) · rows: $rows (expected $EXPECT_ROWS)"
if [ "$tables" != "$EXPECT_TABLES" ] || [ "$rows" != "$EXPECT_ROWS" ]; then
  echo "FAIL: the restored database is not the same as the backup" >&2
  exit 1
fi
echo "== done"
