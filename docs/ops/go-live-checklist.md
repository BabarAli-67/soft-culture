# Going live

In order. Nothing here is optional, and nothing here needs a developer except
where it says so.

## Before the day

### The accounts to open

- [ ] A managed PostgreSQL 16 or later, in or near Pakistan, with point-in-time
      recovery switched on and a window of at least 7 days
- [ ] A managed Redis
- [ ] Object storage for the photographs, with a public read address
- [ ] A CDN in front of the website
- [ ] Sentry, for error reports
- [ ] An uptime service (see [monitoring.md](monitoring.md))
- [ ] The live Safepay account, and its webhook address pointed at
      `https://api.<your domain>/v1/webhooks/safepay`

### The settings file

- [ ] `infra/prod.env` written, from `apps/api/.env.example`, with every secret
      at least 32 characters and generated rather than chosen
- [ ] It is **not** in git. Check: `git check-ignore infra/prod.env`
- [ ] `CORS_ORIGINS` and `ADMIN_ORIGIN` name the real hosts, with no trailing slash
- [ ] `TRUST_PROXY_HOPS` matches how many proxies are actually in front

### The domains

- [ ] `softculture.pk` → the website, `admin.softculture.pk` → the panel,
      `api.softculture.pk` → the API
- [ ] HTTPS on all three, renewing by itself
- [ ] The CDN keeps `/frames/*` and `/images/*` with their immutable cache
      headers and does not rewrite them

## The day itself

- [ ] `npm run lint`, `npm run typecheck`, `npm test` all pass on the commit
      being deployed
- [ ] `npm run freeze:check` passes — the frozen sections are untouched
- [ ] The three images built from that commit, tagged with it
- [ ] `prisma migrate deploy` run against the live database, before the new API
- [ ] `prisma db seed` run **once**, with `SEED_ADMIN_EMAIL` set, to make the
      first super admin
- [ ] That first sign-in works, and the password is changed at once
- [ ] The menu, the prices, the photographs and the recipes are entered in the panel
- [ ] The opening hours are set, and the shop is switched on
- [ ] A real order placed, paid for and refunded, on the live payment account
- [ ] The receipt reads correctly, with the right name, address and tax
- [ ] The kitchen screen shows the order within a second
- [ ] Stock came off the shelf when the order was handed over
- [ ] The dashboard shows that order, and its takings

## Right after

- [ ] The uptime checks are on and have answered at least once
- [ ] An error report reaches Sentry: cause one deliberately on staging, not here
- [ ] The first backup has run, and has left the machine
- [ ] A restore has been practised into a throwaway database
- [ ] `docs/ops/runbook.md` has been read by whoever is on call, with the login
      for every console they would need at two in the morning
- [ ] The client has signed [uat-signoff.md](uat-signoff.md)

## Not done yet, and known

Written here so nobody discovers it on the day:

- Customers are not sent messages about their orders. The message templates can
  be written and saved, and nothing sends them yet. Orders can still be tracked
  by their link.
- Staff cannot change their own password in the panel. Give the one-time
  password in person.
- Everything is built for one branch. The data has `branchId` everywhere, so a
  second branch is work rather than a rewrite, but it is work.
