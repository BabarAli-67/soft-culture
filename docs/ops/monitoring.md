# Watching it, and being told

## What is checked

| Check | What it asks | How often | When to worry |
|---|---|---|---|
| `GET /v1/health` | Can `api` reach Postgres and Redis? | 60s | Two in a row fail |
| `GET /v1/shop/status` | Does the whole order path answer? | 60s | Two in a row fail |
| `GET /` on the website | Is the shop up? | 60s | Two in a row fail |
| `GET /login` on the panel | Can staff sign in? | 5m | Two in a row fail |
| Certificate expiry | All three hosts | daily | Fewer than 14 days left |
| Disk on the API host | Backups and uploads | 5m | Over 85% full |

Any uptime service does this: Better Stack, UptimeRobot, Pingdom, or the load
balancer's own health check. Point it at the table above and nothing more.
`/v1/health` answers 503 rather than 200 when a dependency is down, which is
exactly what a check wants, and the load balancer takes the container out of
rotation on the same answer.

## Being woken up

| How bad | What it looks like | Who |
|---|---|---|
| Wake somebody | Orders cannot be placed; the website or the API is down; Postgres unreachable | Phone call, then a text |
| In the morning | Redis down (orders still work, the live screens do not); one container restarting; 5xx over 1% of requests for 15 minutes | Text |
| Just tell us | A drink has gone sold out; a material is below its level; a payment webhook arrived with a signature that did not match | Email or the shop's own group |

A payment webhook with a wrong signature is **always** worth reading, even one.
It is either a misconfiguration or somebody trying it on.

## Errors

With `SENTRY_DSN` set, `api` reports every unhandled error, with the request id,
the deployment (`DEPLOY_ENV`) and the version (`RELEASE_NAME`). Nothing personal
goes with it: the Authorization header, cookies, the query string, and any
phone, address or password field are blanked before the report leaves
(`apps/api/src/config/reporting.ts`). Leave `SENTRY_DSN` unset and nothing is
sent anywhere, which is what development and the tests want.

Alert on a *new* kind of error rather than on a count: the same error a hundred
times is one problem, and a brand new one is usually the thing that matters.
