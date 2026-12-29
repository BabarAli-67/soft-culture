# Backups, and putting one back

Two things protect the data, and they protect against different accidents.

| | What it covers | How far back |
|---|---|---|
| Point-in-time recovery, on the managed Postgres | The provider losing a disk, and a mistake made minutes ago | Any second in the retention window, 7 days |
| An hourly dump, written off the provider | Losing the provider itself, or the account | 30 days of hourly dumps |

Point-in-time recovery is a setting on the database, not something in this
repository: switch it on, set the window to at least 7 days, and check once a
month that the console still says it is on.

## The hourly dump

`infra/backup/backup.sh`, from cron on the machine that runs `api`:

```cron
7 * * * * DATABASE_URL=... BACKUP_DIR=/var/backups/soft-culture /srv/soft-culture/infra/backup/backup.sh >> /var/log/soft-culture-backup.log 2>&1
```

Each run writes three files:

- `soft-culture-<when>.dump` — the database, in the format `pg_restore` reads
- `.sha256` — so a restore can prove the file arrived whole
- `.counts` — orders, order lines, stock movements and total takings, so a
  restore can prove it put back what it took

Set `BACKUP_UPLOAD_CMD` to the command that copies a file to the object store,
and the three files go off the machine as well. **A dump that has never left the
machine it was taken on is not a backup.**

## Putting one back

Never into the live database. Restore into a new one and swap it in:

```sh
createdb soft_culture_restored
TARGET_URL=postgresql://.../soft_culture_restored \
  infra/backup/restore.sh /var/backups/soft-culture/soft-culture-20261228T090700Z.dump
```

It prints the counts of what came back; compare them with the `.counts` file,
which it also prints. Then point `DATABASE_URL` at the restored database and
restart `api`.

## The drill

Practise it **every quarter**, and after any change to the schema that is more
than adding a column. A backup nobody has restored is a guess.

On a machine with no PostgreSQL command line tools, `infra/backup/drill.mjs`
rehearses the same thing in plain Node: it copies every row out, puts every row
back into an empty database, and then compares a fingerprint of each table taken
from both sides — not just the row counts, a hash over the rows themselves.

```sh
createdb soft_culture_drill
DATABASE_URL=postgresql://.../soft_culture_drill npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
node infra/backup/drill.mjs --from "$DATABASE_URL" --to postgresql://.../soft_culture_drill
```

The migration ledger is left out on purpose: the empty database has its own,
and that is the one that must stay.

### What the drill said last time

| When | How | Result |
|---|---|---|
| 28 December 2026 | `drill.mjs`, PostgreSQL 16, 300 rows across 32 tables | **Passed.** Every one of 32 tables matched, row for row, by count and by hash. |

Write the next line here each quarter. An entry with no result means the drill
was started and never finished, which is the same as not having done it.
