# The load test

What it asks (AC-4.7-2): fifty orders a minute, held for ten minutes, with no
errors, `POST /v1/orders` under 500 ms at the 95th percentile and `GET /v1/menu`
under 150 ms.

Each "order" is the whole path a customer walks: read the menu, price the
basket, place the order. So fifty orders a minute is a hundred and fifty calls a
minute, and the order itself writes to the database.

## Running it

With k6, which is what to use in CI and against staging:

```sh
k6 run -e BASE=https://api-staging.softculture.pk infra/load/orders.js
```

Without k6, the same test in plain Node:

```sh
node infra/load/run.mjs --base http://localhost:4000 --rate 50 --minutes 10
```

Both check the same thresholds and both fail loudly rather than printing numbers
for somebody to interpret.

Run it against **staging**, never against the live shop: it places real orders.
Whatever it runs against needs the shop open and cash orders not asking for a
phone code.

## What it said last time

| When | Where | Orders | Failed | Menu p(95) | Placing p(95) |
|---|---|---|---|---|---|
| 28 December 2026 | Node runner, API built for production, PostgreSQL 16 on the same machine | 497 in 10 minutes | **0** | 33 ms | 83 ms |

Comfortably inside both limits, with the database on the same machine as the API
and sharing it with the test itself. On real hardware, with the database a hop
away, expect the placing figure to rise by that hop and still sit well under 500 ms.

Write the next line here when it is run again — at least before each release
that changes how an order is placed or priced.
