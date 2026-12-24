import { defineConfig } from "vitest/config";

const rule = { lines: 95 };

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text"],
      // One entry per file, so a well-tested file cannot hide a poorly tested one.
      thresholds: {
        "src/pricing.ts": rule,
        "src/delivery.ts": rule,
        "src/order-state.ts": rule,
        "src/rbac.ts": rule,
      },
    },
  },
});
