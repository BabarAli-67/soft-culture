## Sub-phase

SC-x.y: title

## What changed

<!-- Paste the Sub-phase Report here (MASTER_SPEC §14.3). -->

## Definition of Done

- [ ] `npm run lint`, `typecheck`, unit tests and builds pass for every touched workspace.
- [ ] `npm run freeze:check` PASS and `npm run test:visual` PASS (Sections 1–3 untouched).
- [ ] Every acceptance criterion of the card is demonstrated in the report.
- [ ] New logic has tests; business rules live in `@sc/shared`, not duplicated in apps.
- [ ] No secrets committed; new env vars added to `.env.example` and validated at boot.
- [ ] Accessible: keyboard, focus, labels, contrast; works at 360 px width.
- [ ] Docs updated: CHANGELOG, MASTER_SPEC status tracker, ADR if a decision changed.
- [ ] One sub-phase per branch/PR: `feat/sc-x.y-short-name`, Conventional Commits.
