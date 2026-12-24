#!/usr/bin/env node
/**
 * Runs the visual tests with the browser from the official Playwright Docker
 * image, so every machine and CI draw fonts and gradients identically. The site
 * is built and served here; only the browser runs in the container.
 *
 *   npm run test:visual              compare with the committed Linux baselines
 *   npm run test:visual:update       rewrite them (written client approval only)
 *   npm run test:visual -- --local   no Docker: this machine's browser and private,
 *                                    uncommitted baselines (docs/testing.md)
 *
 * Any other argument goes to Playwright, for example `-- --project=mobile`.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const cli = require.resolve("@playwright/test/cli");
const { version } = JSON.parse(readFileSync(require.resolve("@playwright/test/package.json"), "utf8"));

const IMAGE = `mcr.microsoft.com/playwright:v${version}-noble`;
const CONTAINER = "soft-culture-visual";
const PORT = 4311;

const args = process.argv.slice(2).filter((arg) => arg !== "--local");
const local = process.argv.includes("--local");
// The image sets this variable: CI already runs inside it and needs no Docker.
const insideImage = process.env.PLAYWRIGHT_BROWSERS_PATH === "/ms-playwright";

const docker = (...rest) => spawnSync("docker", rest, { encoding: "utf8" });

function runTests(env = {}) {
  const { status } = spawnSync(process.execPath, [cli, "test", ...args], { stdio: "inherit", env: { ...process.env, ...env } });
  return status ?? 1;
}

async function waitForBrowser() {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      await fetch(`http://127.0.0.1:${PORT}`);
      return true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  return false;
}

async function runInContainer() {
  if (docker("info").status !== 0) {
    console.error(
      "test:visual needs Docker, because the baselines are drawn by a Linux browser.\n" +
        "Start or install Docker Desktop, or run a private check on this machine:\n" +
        "  npm run test:visual -- --local",
    );
    return 1;
  }

  docker("rm", "-f", CONTAINER); // left over from an interrupted run
  console.log(`Starting ${IMAGE} (the first run downloads it)`);
  const server = `npx -y playwright@${version} run-server --port ${PORT} --host 0.0.0.0`;
  const started = docker(
    ...["run", "--detach", "--rm", "--init", "--ipc=host", "--name", CONTAINER],
    ...["--publish", `127.0.0.1:${PORT}:${PORT}`, "--user", "pwuser", "--workdir", "/home/pwuser"],
    ...[IMAGE, "/bin/sh", "-c", server],
  );
  if (started.status !== 0) {
    console.error(started.stderr);
    return 1;
  }

  try {
    if (await waitForBrowser()) return runTests({ VISUAL_WS_ENDPOINT: `ws://127.0.0.1:${PORT}/` });
    console.error(`The browser container did not answer within 60 s.\n${docker("logs", CONTAINER).stderr}`);
    return 1;
  } finally {
    docker("rm", "-f", CONTAINER);
  }
}

if (local) {
  console.log("Local mode: private baselines, not the committed Linux ones. This does not satisfy the CI gate.");
  process.exitCode = runTests({ VISUAL_LOCAL: "1" });
} else {
  process.exitCode = insideImage ? runTests() : await runInContainer();
}
