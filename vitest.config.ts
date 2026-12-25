import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.ts"],
    // The first import of the stores takes over 5 s while a build runs next to the tests.
    testTimeout: 20_000,
    // One worker per core, times three shards, once filled all memory of the PC.
    maxWorkers: 4,
  },
});
