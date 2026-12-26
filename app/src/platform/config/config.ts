import { z } from "zod";

const configSchema = z.object({
	DATA_STORE: z.enum(["in-memory", "sqlite"]).default("in-memory"),
	SQLITE_PATH: z.string().min(1).default("data/app.sqlite"),
	BASE_SEPOLIA_RPC_URL: z
		.url({ protocol: /^https?$/ })
		.default("https://sepolia.base.org"),
	DEPLOY_CHECK: z.string().optional(),
});

export type AppConfig = {
	dataStore: "in-memory" | "sqlite";
	sqlitePath: string;
	/** The site faces the internet, so this must be a public address without a key inside. */
	rpcUrl: string;
	/** Whether the server sees the trial variable `DEPLOY_CHECK`. The value itself is never exposed. */
	hasDeployCheck: boolean;
};

/** The only place that reads `process.env`. */
export function loadConfig(
	env: Record<string, string | undefined> = process.env,
): AppConfig {
	const parsed = configSchema.parse(env);
	return {
		dataStore: parsed.DATA_STORE,
		sqlitePath: parsed.SQLITE_PATH,
		rpcUrl: parsed.BASE_SEPOLIA_RPC_URL,
		hasDeployCheck: Boolean(parsed.DEPLOY_CHECK),
	};
}
