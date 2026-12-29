## Summary

<!-- A short description of the change. -->

## Definition of Done

- [ ] `npm run lint`, `typecheck`, unit tests and builds pass for every touched workspace.
- [ ] `npm run freeze:check` PASS and `npm run test:visual` PASS (Sections 1–3 untouched).
- [ ] Every acceptance criterion is demonstrated or explained.
- [ ] New logic has tests; business rules live in `@sc/shared`, not duplicated in apps.
- [ ] No secrets committed; new env vars added to `.env.example` and validated at boot.
- [ ] Accessible: keyboard, focus, labels, contrast; works at 360 px width.
- [ ] Docs updated where relevant (CHANGELOG, ADRs for decisions).
- [ ] Conventional Commits, one topic per branch where possible.
