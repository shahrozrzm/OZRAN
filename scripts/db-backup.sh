#!/usr/bin/env bash
# Off-site database backup with a restore test (used by .github/workflows/db-backup.yml).
#
#   1. Dump SOURCE_URL with pg_dump (custom format) in a READ ONLY session: nothing is written to the source.
#   2. Restore the dump into RESTORE_URL (a scratch database that is wiped) and compare it with the source:
#      same tables, same latest Prisma migration, and the row total is not far below the source's.
#   3. Encrypt the dump with BACKUP_PASSPHRASE (gpg, AES-256) and check that it decrypts to the same bytes.
#   4. Write OUT_DIR/<name>.dump.gpg and OUT_DIR/SHA256SUMS. The plain dump never leaves this machine.
#
# Output holds table names and totals only: no rows, no connection strings, no passphrase.
# Restore a backup: docs/OPERATIONS.md §3.
set -euo pipefail

: "${SOURCE_URL:?SOURCE_URL is required}"
: "${RESTORE_URL:?RESTORE_URL is required}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is required}"
OUT_DIR=${OUT_DIR:-backup-out}
SOURCE_URL="${SOURCE_URL/-pooler./.}" # a read-only session needs Neon's direct address
if [ "${#BACKUP_PASSPHRASE}" -lt 24 ]; then
  echo "BACKUP_PASSPHRASE must be at least 24 characters" >&2
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$OUT_DIR"
name="ozran-db-$(date -u +%Y-%m-%dT%H%MZ)"
dump="$work/$name.dump"
t0=$(date +%s)

# Counts every user table in one query: "schema.table|rows" per line.
count_rows() {
  local url=$1 sql
  sql=$(psql "$url" -X -Atq -v ON_ERROR_STOP=1 -c "
    SELECT string_agg(format('SELECT %L, count(*) FROM %I.%I', schemaname || '.' || tablename, schemaname, tablename), ' UNION ALL ' ORDER BY schemaname, tablename)
    FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')")
  [ -n "$sql" ] || { echo "no tables found" >&2; return 1; }
  # Sorted here, byte by byte, not with ORDER BY: each server would sort by its own collation (Neon's differs from the
  # scratch server's C, e.g. for "_prisma_migrations"), and the two lists are compared line by line.
  psql "$url" -X -Atq -v ON_ERROR_STOP=1 -F '|' -c "$sql" | LC_ALL=C sort
}
latest_migration() {
  psql "$1" -X -Atq -v ON_ERROR_STOP=1 -c "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name DESC LIMIT 1"
}

echo "== 1. dump (read-only session)"
PGOPTIONS="-c default_transaction_read_only=on" pg_dump --dbname="$SOURCE_URL" --format=custom --no-owner --no-privileges --file="$dump"
echo "dump size: $(du -h "$dump" | cut -f1)"

echo "== 2. restore test"
pg_restore --dbname="$RESTORE_URL" --no-owner --no-privileges --clean --if-exists --exit-on-error "$dump"
PGOPTIONS="-c default_transaction_read_only=on" count_rows "$SOURCE_URL" > "$work/source.txt"
count_rows "$RESTORE_URL" > "$work/restored.txt"
cut -d'|' -f1 "$work/source.txt" > "$work/source.tables"
cut -d'|' -f1 "$work/restored.txt" > "$work/restored.tables"
if ! diff -q "$work/source.tables" "$work/restored.tables" > /dev/null; then
  echo "FAIL: the restored database does not have the same tables:" >&2
  diff "$work/source.tables" "$work/restored.tables" >&2 || true
  exit 1
fi
src_mig=$(PGOPTIONS="-c default_transaction_read_only=on" latest_migration "$SOURCE_URL")
res_mig=$(latest_migration "$RESTORE_URL")
if [ "$src_mig" != "$res_mig" ]; then
  echo "FAIL: latest migration differs (source $src_mig, restored $res_mig)" >&2
  exit 1
fi
tables=$(wc -l < "$work/source.txt")
src_rows=$(awk -F'|' '{s+=$2} END {print s+0}' "$work/source.txt")
res_rows=$(awk -F'|' '{s+=$2} END {print s+0}' "$work/restored.txt")
# The source keeps changing after the dump (sessions, rate-limit buckets, cron runs), so a few tables may differ.
changed=$(paste -d'|' "$work/source.txt" "$work/restored.txt" | awk -F'|' '$2 != $4 {print $1}' | paste -sd, -)
echo "tables: $tables · rows in backup: $res_rows · rows in source now: $src_rows · latest migration: $res_mig"
[ -z "$changed" ] || echo "changed since the dump (expected for busy tables): $changed"
if [ "$res_rows" -eq 0 ] || [ $((res_rows * 2)) -lt "$src_rows" ]; then
  echo "FAIL: the backup has far fewer rows than the source" >&2
  exit 1
fi

echo "== 3. encrypt"
gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 \
  --symmetric --cipher-algo AES256 --s2k-digest-algo SHA512 --s2k-mode 3 --s2k-count 65011712 \
  --output "$OUT_DIR/$name.dump.gpg" "$dump" 3<<< "$BACKUP_PASSPHRASE"
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$OUT_DIR/$name.dump.gpg" 3<<< "$BACKUP_PASSPHRASE" > "$work/check.dump"
if ! cmp -s "$dump" "$work/check.dump"; then
  echo "FAIL: the encrypted file does not decrypt to the dump" >&2
  exit 1
fi
(cd "$OUT_DIR" && sha256sum "$name.dump.gpg" > SHA256SUMS)
echo "encrypted: $name.dump.gpg ($(du -h "$OUT_DIR/$name.dump.gpg" | cut -f1)), decrypt check OK"
echo "== done in $(( $(date +%s) - t0 ))s"
