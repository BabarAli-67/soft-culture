# Runbook — Soft Culture

Day to day, and what to do when something goes wrong. Written for whoever is on
call, not for whoever wrote the code.

## What runs where

| Piece | What it is | Where |
|---|---|---|
| `web` | The shop website customers use | Container, port 3000, behind the load balancer |
| `admin` | The staff panel | Container, port 3001, behind the load balancer |
| `api` | Everything else: orders, menu, stock, payments | Container, port 4000 |
| Postgres | All the data | Managed service, with point-in-time recovery on |
| Redis | Sessions' rate limits and the live screens | Managed service |
| CDN | `/frames/*` and `/images/*` | In front of `web` |

Nothing talks to Postgres or Redis except `api`.

## Starting and stopping

```sh
docker compose -f infra/docker-compose.prod.yml --env-file infra/prod.env up -d
docker compose -f infra/docker-compose.prod.yml logs -f api
docker compose -f infra/docker-compose.prod.yml restart api
```

A restart of `api` is safe at any time: an order half-placed is either written
or not, never half-written, and the stock job picks up where it left off.

## Putting a new version out

1. Build the three images, tagged with the commit:
   ```sh
   docker build -f infra/api.Dockerfile -t soft-culture-api:$(git rev-parse --short HEAD) .
   docker build -f infra/web.Dockerfile --build-arg NEXT_PUBLIC_SITE_URL=https://softculture.pk --build-arg NEXT_PUBLIC_API_URL=https://api.softculture.pk -t soft-culture-web:$(git rev-parse --short HEAD) .
   docker build -f infra/admin.Dockerfile --build-arg NEXT_PUBLIC_API_URL=https://api.softculture.pk -t soft-culture-admin:$(git rev-parse --short HEAD) .
   ```
2. Run the migrations **before** the new `api` starts. They only ever add:
   ```sh
   docker run --rm -e DATABASE_URL="$DATABASE_URL" soft-culture-api:<tag> npx prisma migrate deploy
   ```
3. Set `API_IMAGE`, `WEB_IMAGE`, `ADMIN_IMAGE` and `RELEASE_NAME` in `prod.env`, then `up -d`.
4. Check: `curl -fsS https://api.softculture.pk/v1/health`, open the website, sign in to the panel.

### Going back

The images are tagged by commit, so going back is setting the three image tags
to the last good commit and running `up -d` again. **Do not roll the database
back**: every migration only adds, so an older `api` runs against a newer
database. If a migration itself is the problem, write a new one that undoes it.

## When something is wrong

### The website is up but nothing can be ordered
Look at `/v1/shop/status`. `CLOSED` means the weekly hours or a holiday; `OVERRIDE`
means somebody pressed "Shut the shop now" in the panel, under Brand and settings.

### Orders are being refused with 503
`api` cannot reach Postgres or Redis. `/v1/health` says which. Redis being down
stops the live screens and the rate limits; orders keep working.

### A drink says sold out and the shelf is full
The stock the drink needs is below its level, plus the reserve. Inventory shows
which material. Restocking it clears the warning within five seconds.

### The dashboard is slow
Every figure is one SQL aggregate over an index. If it is slow, something is
wrong with the indexes rather than the code:
```sql
EXPLAIN ANALYZE SELECT sum("totalPaisa") FROM orders
WHERE "branchId" = '...' AND "placedAt" >= now() - interval '30 days';
```
It should use `orders_branchId_placedAt_idx`. If it does not, `ANALYZE orders;`.

### Stock has stopped moving by itself
The job runs every five seconds inside `api`. `stock_tasks` with an old
`createdAt` and no matching movements means it has stopped: restart `api`. The
job sweeps for anything it missed, so nothing is lost.

### An error nobody can explain
With `SENTRY_DSN` set, every unhandled error is reported with its request id.
The API's own logs carry the same id, so the two line up. Nothing personal goes
to Sentry: see `apps/api/src/config/reporting.ts`.

## Keeping an eye on it

See [monitoring.md](monitoring.md) for the checks and who gets woken up, and
[load-test.md](load-test.md) for what the shop has been shown to carry.

## Backups

See [backup-restore.md](backup-restore.md). A restore is practised quarterly;
the last drill is recorded at the bottom of that file.

## Things to know

- Every order keeps a copy of the settings it was placed under. Changing tax or
  the delivery rate never changes an old order's total.
- Every order line keeps the materials it used. Changing a recipe never changes
  an old month's profit.
- Staff passes last fifteen minutes. Switching somebody off closes their
  sessions at once.
- The hero frames are content-addressed, so they are cached for a year. A new
  set of frames gets a new folder; the old one can be deleted a day later.
