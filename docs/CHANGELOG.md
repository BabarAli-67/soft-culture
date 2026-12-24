# Changelog

One entry per sub-phase (`docs/MASTER_SPEC.md`). Any change to a freeze or visual baseline must be logged here with the client's written approval (guardrail G-08).

## SC-1.3 · Monorepo split — 2026-12-22

- Moved the site to `apps/web`, the film and logo sources to `apps/web/media-src`, and the Python scripts to `tools/media`. All 1,053 files are pure renames.
- The root `package.json` is now an npm workspace root. The site is the package `@sc/web`. Dependency versions are unchanged.
- Commands run from the root: `npm run dev:web` replaces `npm run dev`, and `npm run build:web` replaces `npm run build`.
- `turbopack.root`, the media script paths, the dev launcher, `.gitignore` and the Playwright web server folder now point at the new layout.

Baseline changes: none.

## SC-1.1 · Freeze baseline & guard — 2026-12-22

- Added `tools/freeze/manifest.json`: the SHA-256 baseline for the frozen Sections 1–3 (23 entries, identical to MASTER_SPEC Appendix B).
- Added `tools/freeze/check.mjs`: verifies the baseline and exits 1 on any change, rename or missing file. Accepts `--app-root <dir>`.
- Added `npm run freeze:check` and `npm run freeze:print`.
- Added `.gitattributes`: LF for text, binary rules for media and documents. The repository was not renormalized.

Baseline changes: none.
