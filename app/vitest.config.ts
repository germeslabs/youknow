import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		tsconfigPaths: true,
		alias: {
			// Next resolves this marker itself; outside Next it throws on import.
			"server-only": fileURLToPath(
				new URL("./test/support/server-only.ts", import.meta.url),
			),
		},
	},
	test: {
		include: ["src/**/*.test.{ts,tsx}", "test/**/*.test.{ts,tsx}"],
		restoreMocks: true,
		unstubEnvs: true,
	},
});
