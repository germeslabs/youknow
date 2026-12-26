import { defineConfig } from "vitest/config";

/**
 * The window of the finished app, read and pressed through the accessibility interface of the system. It installs the real
 * app, so use a clean machine. Needs `CANDIDATE=<folder with one installer>`, `CLIENTS=<folder with Codex and Claude Code>`,
 * a desktop session, the network and the right to install programs. `EVIDENCE=<folder>` keeps the screenshots.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ["tests/window/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 180_000,
    hookTimeout: 300_000,
  },
});
