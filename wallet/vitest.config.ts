import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ["src/**/*.test.ts", "tests/**/*.test.{ts,tsx}"],
    exclude: [
      "tests/native/**",
      "tests/package/**",
      "tests/acceptance/**",
      "tests/window/**",
      "tests/markers/**",
    ],
    restoreMocks: true,
  },
});
