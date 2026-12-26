import "server-only";
import { loadConfig } from "#/platform/config/config";

export type Health = { status: "ok"; deployCheck: boolean };

/** Reads the environment on every call, so it shows what the running deployment sees. */
export function getHealth(): Health {
	return { status: "ok", deployCheck: loadConfig().hasDeployCheck };
}
