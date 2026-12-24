# @sc/shared

The business rules of Soft Culture, in one place for the storefront, admin and API (guardrail G-04). If a rule about price, delivery, order status or permissions is needed anywhere, import it from here. Do not rewrite it.

| File | Rules |
|---|---|
| `money.ts` | Whole paisa only; `formatRs` for display |
| `phone.ts` | Pakistani mobiles to E.164 |
| `pricing.ts` | Line price, add-on group rules, order totals |
| `delivery.ts` | Fee per started km, radius, minimum fee, free delivery |
| `order-state.ts` | Order and payment life cycles |
| `rbac.ts` | Roles, blueprint §5 matrix, permissions |
| `schemas/` | Request and response shapes of the public API |

```ts
import { can, formatRs, linePrice, normalizePhone } from "@sc/shared";
```

Every rule throws a `DomainError` subclass (`PricingError`, `PhoneError` and so on). Branch on its `code`, not its message.

Two checks are separate on purpose when an order moves: `can(role, permission)` says whether the user holds the permission, and `assertTransition(from, to, permission, orderType)` says whether that permission allows the move.

## Commands

From the repository root:

```
npm test -w @sc/shared               tests with coverage (95% of lines in the rule files)
npm run test:watch -w @sc/shared
npm run build -w @sc/shared          compiles to dist/
```

`npm install` also builds `dist/`. After changing a rule, build again before running an app that uses it.
