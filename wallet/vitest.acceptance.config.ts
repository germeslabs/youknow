import { defineConfig } from "vitest/config";

/**
 * The installed candidate with the real Codex and Claude Code, see docs/specs/wallet/w19-acceptance.md. It installs and removes
 * the real app, so use a clean machine with a desktop session, the network and the right to install programs.
 * `CANDIDATE` is a folder with one installer and its description, `CLIENTS` one where npm has installed both clients.
 * With `EVIDENCE` the results are written into that folder.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ["tests/acceptance/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 180_000,
    hookTimeout: 300_000,
  },
});
