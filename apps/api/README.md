# @sc/api

The Soft Culture API: NestJS 12, Prisma 7, PostgreSQL 16, Redis 7. Routes start with `/v1`.

## Start it

From the repository root, with Docker running:

```
docker compose -f infra/docker-compose.yml up -d
cp apps/api/.env.example apps/api/.env
npm run db:deploy -w @sc/api
npm run dev -w @sc/api
```

- Health: http://localhost:4000/v1/health
- API docs (not in production): http://localhost:4000/v1/docs

If port 5432 or 6379 is taken, copy `infra/.env.example` to `infra/.env`, change the port there, and use the same port in `apps/api/.env`.

Only the databases run in Docker. The API runs directly on your machine, so reloading stays fast on Windows, where Docker Desktop's file sharing is slow.

## Commands

| Command (add `-w @sc/api`) | |
|---|---|
| `npm test` | Tests that need no database |
| `npm run test:e2e` | Tests against the servers above. Set `DATABASE_URL` and `REDIS_URL` to use others |
| `npm run db:migrate` | Create a migration while developing |
| `npm run db:deploy` | Apply migrations |
| `npm run db:seed` | Seed the database |

Keep `prisma` and `@prisma/client` on the same exact version. Do not run `npm i prisma@latest`: that tag currently points to a version 8 release candidate.

## Adding a route

```ts
@Post("quote")
@Throttle({ default: { ttl: 60_000, limit: 30 } })
quote(@Body({ schema: cartQuoteRequestSchema }) request: CartQuoteRequest) {}
```

- **Validation:** pass a schema from `@sc/shared`. The handler gets the parsed value. A parameter without a schema is not checked.
- **Errors:** throw a Nest `HttpException` or let an `@sc/shared` rule throw. Both become `application/problem+json`. Anything else is a 500 that reveals nothing; its `requestId` finds the log line.
- **Rate limit:** 120 requests a minute per caller and route, unless `@Throttle` sets another. If Redis is down, requests are let through.
- **Logs:** never log a request body. Phone numbers, addresses and tokens are removed anyway (`src/common/logging.ts`), but only as a safety net. Add new private field names to the list there.

## Docker image

```
docker build -f infra/api.Dockerfile -t soft-culture-api .
```

It does not run migrations. Run `npm run db:deploy` as a separate step before releasing.
