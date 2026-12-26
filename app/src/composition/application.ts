import "server-only";
import { createInMemoryMemberDirectory } from "#/features/members/adapters/in-memory/in-memory-member-directory";
import { loadConfig } from "#/platform/config/config";
import { generateId } from "#/platform/runtime/generate-id";
import { systemClock } from "#/platform/runtime/system-clock";
import { type Application, createApplication } from "./create-application";
import { createTaskStore } from "./create-task-store";
import { demoMembers } from "./demo-members";

// Next can load this module more than once per process (pages and route handlers are bundled
// separately, and dev reloads it), so the instance lives on `globalThis`, not in module scope.
const globalScope = globalThis as typeof globalThis & {
	__application?: Application;
};

/** The production wiring, created on first use so that `next build` opens no connections. */
export function getApplication(): Application {
	globalScope.__application ??= createApplication({
		taskStore: createTaskStore(loadConfig()),
		memberDirectory: createInMemoryMemberDirectory(demoMembers),
		clock: systemClock,
		generateId,
	});
	return globalScope.__application;
}
