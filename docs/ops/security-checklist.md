# Security checklist

Against OWASP ASVS 4.0 level 1, which is the level for an application like this
one. Each line says what was checked, and where the answer lives in the code.

**No critical item is open.** Three items are accepted with a reason, written out
at the bottom; none of them is critical.

## Who you are, and staying signed in

| | Item | Where |
|---|---|---|
| ✅ | Passwords are hashed with argon2id, never stored or logged in the clear | `apps/api/src/modules/auth/passwords.ts` |
| ✅ | A wrong password costs the same time as an unknown email, so emails cannot be fished out | `dummyHash` in the same file |
| ✅ | Five wrong passwords locks the account for fifteen minutes | `staff_users.lockedUntil` |
| ✅ | The access pass lasts fifteen minutes; the refresh pass is a cookie the website cannot read | `tokens.service.ts` |
| ✅ | Signing out, and being switched off, revoke every refresh pass | `staff.service.ts` |
| ✅ | A change of rights makes an existing pass untrustworthy and it is re-checked | `permissionVersion` |
| ✅ | A new member of staff gets a one-time password, shown once and never stored readably | `staff.service.ts` |
| ⚠️ | They are not *forced* to change it before using the panel | accepted, below |

## What each person may do

| | Item | Where |
|---|---|---|
| ✅ | Every admin route states the right it needs; nothing is open by being forgotten | `@RequirePermission` on every controller |
| ✅ | The rights come from the database, not from anything the browser sent | `rbac.service.ts` |
| ✅ | The panel hiding a page is a courtesy; the API refuses on its own account | `proxy.ts` comment, and the 403 tests |
| ✅ | Money, settings and staff belong to the super admin alone | `ACCESS_MATRIX` in `@sc/shared` |
| ✅ | Nobody can change their own role or switch themselves off | the staff screen, and the role check |

## What comes in

| | Item | Where |
|---|---|---|
| ✅ | Every body, query and header is parsed by a zod schema before it is used | `@Body({ schema })` everywhere |
| ✅ | Money is in paisa, as integers; no price is ever read from the browser | `pricing.service.ts` |
| ✅ | The total the customer agreed to is checked against the server's own | `TotalChangedException` |
| ✅ | Every database call goes through Prisma or a parameterised query | no string-built SQL anywhere |
| ✅ | Uploads are checked by their actual content, not their name, and are given new names | `uploads.controller.ts` |
| ✅ | An order can be placed twice over and is only taken once | `idempotency_keys` |

## What goes out

| | Item | Where |
|---|---|---|
| ✅ | The security policy is enforced, not merely reported, on both sites | `apps/admin/src/lib/csp.ts`, `apps/web/next.config.ts` |
| ✅ | The panel refuses inline script outright, with a fresh nonce per page | `apps/admin/src/proxy.ts` |
| ⚠️ | The shop website still allows inline script | accepted, below |
| ✅ | Neither site can be put in a frame | `frame-ancestors 'none'` and `X-Frame-Options` |
| ✅ | HSTS, nosniff and a sensible referrer policy on both | both `next.config.ts` |
| ✅ | The API answers only the origins it is told to | `CORS_ORIGINS`, checked at boot |
| ✅ | Errors are RFC 7807 problems and never carry a stack trace | `ProblemFilter` |
| ✅ | Logs are JSON with the request id, and redact phone, address and Authorization | `setup.ts` |
| ✅ | Nothing personal leaves with an error report | `reporting.ts` |

## Secrets and settings

| | Item | Where |
|---|---|---|
| ✅ | Every variable is checked at boot; a missing one stops the process | `config/env.ts` |
| ✅ | Secrets are at least 32 characters, and the example values are refused | `secret` in the same file |
| ✅ | `.env` is ignored by git; only `.env.example` is committed | `.gitignore` |
| ✅ | No payment or maps key ever reaches the browser | they are read only on the server |
| ✅ | The images copy files by name, so a local `.env` cannot end up in one | the three Dockerfiles |
| ✅ | Containers run as a user that cannot write the application's own code | `USER node` |

## Payments

| | Item | Where |
|---|---|---|
| ✅ | Every webhook's signature is checked before anything else | `webhooks/*.ts` |
| ✅ | The amount, the currency and the order code are checked against the order | same |
| ✅ | Nothing in a return URL is believed | the same handlers |
| ✅ | A webhook arriving twice settles the order once | the payment's own unique key |

## The data

| | Item | Where |
|---|---|---|
| ✅ | Point-in-time recovery is on, and a restore has actually been practised | `docs/ops/backup-restore.md` |
| ✅ | Backups leave the machine they are taken on | `BACKUP_UPLOAD_CMD` |
| ✅ | Phone numbers are stored once, in one place, and redacted in logs | `customers` |
| ✅ | A staff action that matters is written to a trail nothing updates | `audit_logs` |

## Accepted, with a reason

1. **The shop website allows inline script.** A nonce has to be made per request,
   which would mean the home page is rendered per request: it would lose its
   prerender, and the hero frames their place at the edge. The site renders
   nothing a visitor typed and loads no third-party script, so the usual way in
   is not there. Everything else in the policy — no script from another origin,
   no eval, no plugins, no framing, no form posted elsewhere — is enforced. The
   way to close it is Next's hash-based policy (`experimental.sri`), which keeps
   the prerender; it is experimental today. *Not critical.*
2. **A one-time password is not forced to be changed.** The panel shows who is
   still on their first password, and the trail records who gave it to them, but
   there is no "change your password" page yet. Until there is, hand the password
   over in person and change the role rather than reusing an account. *Not critical.*
3. **Four high advisories in `mysql2`.** It arrives with the Prisma command line,
   which only ever runs during a build and a migration, never in a running
   container — `api.Dockerfile` installs without optional dependencies, so it is
   not in the image at all. It will go with the next Prisma major version.
   *Not critical: not present in anything that runs in production.*

## What to do again, and when

| | How often |
|---|---|
| `npm audit`, and read what is new | every release |
| The restore drill | quarterly |
| Who still has a staff account, and what they may do | quarterly |
| Rotate the JWT and webhook secrets | yearly, and whenever somebody leaves |
| Read this list again | yearly, and after any change to who may do what |
