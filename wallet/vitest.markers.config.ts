import { defineConfig } from "vitest/config";

/**
 * Looks for made-up keys in everything that the running app shows, writes and sends. First `pnpm desktop:markers`. Needs a
 * desktop session, the network and `CLIENTS=<folder with Codex and Claude Code>`. `EVIDENCE=<folder>` keeps the result.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ["tests/markers/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
