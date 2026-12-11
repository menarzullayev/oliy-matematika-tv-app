import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The API tests start real servers on ports derived from the pid and share one seed DB:
    // one file at a time, as `node --test --test-concurrency=1` did before.
    fileParallelism: false,
    globalSetup: ["./api/test/global-setup.mjs"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    include: [
      "api/test/**/*.test.mjs",
      "bot/test/**/*.test.mjs",
      "packages/*/test/**/*.test.mjs",
      "webapp/test/**/*.test.ts",
    ],
  },
});
