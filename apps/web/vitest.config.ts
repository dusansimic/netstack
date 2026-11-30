import os from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    passWithNoTests: true,
    // Keep two cores free locally; use everything on CI.
    maxWorkers: process.env.CI ? "100%" : Math.max(1, os.availableParallelism() - 2),
  },
});
