import { defineConfig } from "@playwright/test";

/**
 * Visual and behaviour lock for the frozen Sections 1–3 (docs/testing.md).
 * Run it with `npm run test:visual`, which supplies the Linux browser.
 */
const PORT = 4310;
// Reports live in node_modules/.cache so git, ESLint and tsc never see them.
const CACHE = "node_modules/.cache/visual";
const local = process.env.VISUAL_LOCAL === "1";
const wsEndpoint = process.env.VISUAL_WS_ENDPOINT;

const desktop = { viewport: { width: 1440, height: 900 } };

export default defineConfig({
  testDir: "tests/visual",
  outputDir: `${CACHE}/results`,
  // A normal run must never write a baseline; only test:visual:update does.
  updateSnapshots: "none",
  fullyParallel: true,
  workers: 3,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 90_000,
  reporter: [["list"], ["html", { open: "never", outputFolder: `${CACHE}/report` }]],
  expect: {
    timeout: 20_000,
    toHaveScreenshot: {
      animations: "disabled",
      maxDiffPixelRatio: 0.01,
      stylePath: "tests/visual/capture.css",
      // One set of images for every machine: they are only ever made on Linux.
      pathTemplate: `${local ? `${CACHE}/local-baselines` : "{testDir}/__snapshots__"}/{projectName}/{arg}{ext}`,
    },
  },
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Lets the browser inside the container reach the site served on this machine.
    connectOptions: wsEndpoint ? { wsEndpoint, exposeNetwork: "<loopback>" } : undefined,
  },
  projects: [
    { name: "desktop", grep: /@motion/, use: desktop },
    { name: "mobile", grep: /@motion/, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "reduced-motion", grep: /@reduced/, use: { ...desktop, contextOptions: { reducedMotion: "reduce" } } },
  ],
  // Always a fresh production build, so the result describes the code on disk.
  webServer: {
    cwd: "apps/web",
    command: `npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
