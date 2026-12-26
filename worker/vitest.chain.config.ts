import { defineConfig } from "vitest/config";

/** Tests against a local node. They need Foundry, so `pnpm validate` does not run them. */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { include: ["test/chain/**/*.test.ts"], testTimeout: 30_000 },
});
