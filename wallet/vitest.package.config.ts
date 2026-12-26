import { defineConfig } from "vitest/config";

/**
 * The finished installers on this computer. It installs and removes the real app, so use a clean machine. Needs
 * `PACKAGES=<folder with an old and a new installer>`, a desktop session, the network and the right to install programs.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ["tests/package/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 300_000,
  },
});
