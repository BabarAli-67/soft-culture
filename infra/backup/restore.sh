#!/usr/bin/env bash
# Puts a backup back, into a database that must already exist and be empty.
#
#   TARGET_URL=postgresql://... infra/backup/restore.sh /var/backups/soft-culture/soft-culture-....dump
#
# It never writes to the live database by accident: TARGET_URL has to be given
# and must not be the same as DATABASE_URL.
set -euo pipefail

file="${1:?give the dump to restore}"
: "${TARGET_URL:?set TARGET_URL to the database to restore into}"

if [ "${TARGET_URL}" = "${DATABASE_URL:-}" ]; then
  echo "TARGET_URL is the live database. Restore into a new one and swap it in." >&2
  exit 1
fi

if [ -f "${file}.sha256" ]; then
  echo "Checking the file is whole"
  sha256sum --check "${file}.sha256"
fi

# -j4 restores four tables at once; --exit-on-error stops at the first problem
# rather than leaving half a database behind.
pg_restore --dbname="${TARGET_URL}" --no-owner --no-privileges --jobs=4 --exit-on-error "${file}"

echo "Counting what came back"
psql --dbname="${TARGET_URL}" --no-align --tuples-only --command "
  SELECT 'orders=' || (SELECT count(*) FROM orders)
      || ' items=' || (SELECT count(*) FROM order_items)
      || ' movements=' || (SELECT count(*) FROM stock_movements)
      || ' takings=' || (SELECT coalesce(sum(\"totalPaisa\"), 0) FROM orders WHERE \"placedAt\" IS NOT NULL)
"

if [ -f "${file}.counts" ]; then
  echo "It should read:"
  cat "${file}.counts"
fi
