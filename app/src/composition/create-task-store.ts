import { createInMemoryTaskStore } from "#/features/tasks/adapters/in-memory/in-memory-task-store";
import { createSqliteTaskStore } from "#/features/tasks/adapters/sqlite/sqlite-task-store";
import type { ITaskStore } from "#/features/tasks/ports/task-store";
import type { AppConfig } from "#/platform/config/config";
import { createSqliteDatabase } from "#/platform/sqlite/client";

/** The one place that decides which adapter stands behind the port. */
export function createTaskStore(config: AppConfig): ITaskStore {
	switch (config.dataStore) {
		case "in-memory":
			return createInMemoryTaskStore();
		case "sqlite":
			return createSqliteTaskStore(createSqliteDatabase(config.sqlitePath));
	}
}
