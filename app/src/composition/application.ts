import "server-only";
import { setTimeout as sleep } from "node:timers/promises";
import { deployments } from "@youknow/shared";
import { createChainClient } from "#/platform/chain/client";
import { loadConfig } from "#/platform/config/config";
import { generateId } from "#/platform/runtime/generate-id";
import { generateSalt } from "#/platform/runtime/generate-salt";
import { systemClock } from "#/platform/runtime/system-clock";
import { createSqliteDatabase } from "#/platform/sqlite/client";
import { type Application, createApplication } from "./create-application";

/** Next can load this module more than once in one process, and each copy would open its own database. */
const holder = globalThis as { youknowApplication?: Application };

export function getApplication(): Application {
	holder.youknowApplication ??= build();
	return holder.youknowApplication;
}

function build(): Application {
	const { dataStore, sqlitePath, rpcUrl } = loadConfig();
	return createApplication({
		db: createSqliteDatabase(dataStore === "sqlite" ? sqlitePath : ":memory:"),
		chain: createChainClient(rpcUrl),
		deployments,
		generateSalt,
		generateId,
		clock: systemClock,
		sleep: (ms) => sleep(ms),
	});
}
