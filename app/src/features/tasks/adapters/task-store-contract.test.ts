import { describe, expect, it } from "vitest";
import { createSqliteDatabase } from "#/platform/sqlite/client";
import type { Task } from "../domain/task";
import type { ITaskStore } from "../ports/task-store";
import { createInMemoryTaskStore } from "./in-memory/in-memory-task-store";
import { createSqliteTaskStore } from "./sqlite/sqlite-task-store";

/** Behavior use cases rely on. Add every new adapter to this list. */
const adapters: [name: string, createStore: () => ITaskStore][] = [
	["in-memory", createInMemoryTaskStore],
	["sqlite", () => createSqliteTaskStore(createSqliteDatabase())],
];

function testTask(taskId: string, overrides: Partial<Task> = {}): Task {
	return {
		taskId,
		title: "Write docs",
		assigneeId: "ada",
		status: "open",
		createdAt: new Date("2026-01-01T00:00:00Z"),
		...overrides,
	};
}

describe.each(adapters)("%s task store (ITaskStore contract)", (_, create) => {
	it("inserts, loads and updates tasks", async () => {
		const store = create();
		const task = testTask("task-1");
		await store.insert(task);

		expect(await store.load("task-1")).toEqual(task);
		expect(await store.load("missing")).toBeNull();

		await store.update({ ...task, status: "done" });
		expect(await store.load("task-1")).toEqual({ ...task, status: "done" });
	});

	it("lists newest first and filters by assignee", async () => {
		const store = create();
		await store.insert(testTask("old"));
		await store.insert(
			testTask("new", {
				assigneeId: "grace",
				createdAt: new Date("2026-01-02T00:00:00Z"),
			}),
		);
		const ids = (tasks: Task[]) => tasks.map((task) => task.taskId);

		expect(ids(await store.list({}))).toEqual(["new", "old"]);
		expect(ids(await store.list({ assigneeId: "ada" }))).toEqual(["old"]);
	});
});
