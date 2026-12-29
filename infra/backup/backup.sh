#!/usr/bin/env bash
# A backup of the whole database, written to the object store.
#
#   DATABASE_URL=... BACKUP_DIR=/var/backups/soft-culture infra/backup/backup.sh
#
# Run it from cron once an hour. Point-in-time recovery is a setting on the
# managed Postgres itself, and is what covers the minutes between backups; this
# file is the copy that leaves the provider, so a mistake there is survivable.
set -euo pipefail

: "${DATABASE_URL:?set DATABASE_URL}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/soft-culture}"
KEEP_DAYS="${KEEP_DAYS:-30}"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="${BACKUP_DIR}/soft-culture-${stamp}.dump"
mkdir -p "${BACKUP_DIR}"

# -Fc is the compressed format pg_restore reads, and it restores in parallel.
pg_dump --dbname="${DATABASE_URL}" --format=custom --no-owner --no-privileges --file="${file}"

# What it should look like when it comes back, so a restore can be checked.
sha256sum "${file}" > "${file}.sha256"
psql --dbname="${DATABASE_URL}" --no-align --tuples-only --command "
  SELECT 'orders=' || (SELECT count(*) FROM orders)
      || ' items=' || (SELECT count(*) FROM order_items)
      || ' movements=' || (SELECT count(*) FROM stock_movements)
      || ' takings=' || (SELECT coalesce(sum(\"totalPaisa\"), 0) FROM orders WHERE \"placedAt\" IS NOT NULL)
" > "${file}.counts"

echo "Wrote ${file}"

# Anything older than KEEP_DAYS goes, including its checksum and counts.
find "${BACKUP_DIR}" -name 'soft-culture-*' -type f -mtime "+${KEEP_DAYS}" -delete

if [ -n "${BACKUP_UPLOAD_CMD:-}" ]; then
  # For example: aws s3 cp --endpoint-url ... {} s3://bucket/
  echo "Uploading"
  for one in "${file}" "${file}.sha256" "${file}.counts"; do
    # shellcheck disable=SC2086
    ${BACKUP_UPLOAD_CMD} "${one}"
  done
fi
