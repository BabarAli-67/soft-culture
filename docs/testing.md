# Testing

## The freeze on Sections 1–3

Two checks protect the hero film, The Pour Edit and Pressed (`docs/MASTER_SPEC.md` §3). Run both before every pull request.

| Command | What it catches |
|---|---|
| `npm run freeze:check` | Any change to the frozen files themselves |
| `npm run test:visual` | Anything that changes how those sections look or behave, including changes made elsewhere |

If one fails, fix the page. Do not update the baseline to make it pass.

## Running the visual tests

`npm run test:visual` needs Docker. It builds the site, serves it on this machine, and opens it with the Linux browser from the official Playwright image, because Windows, macOS and Linux draw text slightly differently. The first run downloads the image.

- One project: `npm run test:visual -- --project=mobile`
- Report with side-by-side differences: `npx playwright show-report node_modules/.cache/visual/report`

### Without Docker

```
npm run test:visual:update -- --local
npm run test:visual -- --local
```

The first command saves private baselines for this machine in `node_modules/.cache`. Make them from a clean checkout **before** you start changing things. The second compares against them. This is useful while working, but it does not replace the Linux run.

## What is locked

- **Screenshots** at 1440×900 and 390×844: the hero at 0, 30 and 60%, The Pour Edit at 0, 50 and 100%, Pressed before the impact and after the photo opens. With reduced motion: the top of each section. Up to 1% of pixels may differ.
- **Wording**, exactly, in `tests/visual/__snapshots__/copy.txt`. One changed word can stay under the 1% limit, so the screenshots alone would miss it.
- **Behaviour**: hero frames follow the scroll, the Pour Edit list follows the cards, the numbers end at 18, 9 and 28, the three sections keep their order, and no in-page link is broken.

Not captured: the site header, the film grain, the moving marquee words (`tests/visual/capture.css`), and the liquid pour after 80% of the hero, which is animated by time. New fixed elements outside the header, such as the mobile order bar in SC-2.3, must be added to `capture.css`.

## Updating a baseline

**Baselines change only with the client's written approval** (guardrail G-08).

1. Get the approval in writing.
2. Screenshots: `npm run test:visual:update`, with Docker and never with `--local`. Wording: edit `copy.txt` by hand.
3. Look at every changed image.
4. Record the change, who approved it and the date in `docs/CHANGELOG.md`.

Upgrading `@playwright/test` changes the browser and may change the images. Treat it as a baseline update.
