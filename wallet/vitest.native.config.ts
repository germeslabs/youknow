import { defineConfig } from "vitest/config";

/** The built app on this system: `pnpm desktop:build` first. Needs a desktop session, on a server `xvfb-run`. */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ["tests/native/**/*.test.ts"],
    // One app for each user is the rule that these tests are about.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
