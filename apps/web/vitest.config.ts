import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    passWithNoTests: true,
    // Keep two cores free locally; use everything on CI.
    maxWorkers: process.env.CI ? "100%" : Math.max(1, os.availableParallelism() - 2),
  },
});
