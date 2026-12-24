import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Unit tests for the storefront's own logic — the pure functions behind a
 * component, not the rendering. The frozen sections are covered by the
 * Playwright suite in tests/visual instead.
 */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["src/**/*.test.ts"] },
});
