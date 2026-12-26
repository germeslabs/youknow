import { describe, expect, it, vi } from "vitest";
import { createInMemoryTaskStore } from "../../adapters/in-memory/in-memory-task-store";
import type { Assignee } from "../../domain/task";
import { createTaskForAssignee } from "./create-task";

const ada: Assignee = {
	assigneeId: "ada",
	displayName: "Ada",
	canTakeTasks: true,
};
const now = new Date("2026-01-01T00:00:00Z");

function createDeps(assignee: Assignee | null = ada) {
	const store = createInMemoryTaskStore();
	const loadAssignee = vi.fn(async () => assignee);
	return {
		store,
		loadAssignee,
		deps: {
			loadAssignee,
			insertTask: store.insert,
			clock: { now: () => now },
			generateId: (prefix: string) => `${prefix}-1`,
		},
	};
}

describe("createTaskForAssignee", () => {
	it("stores an open task with a normalized title", async () => {
		const { deps, store } = createDeps();

		const task = await createTaskForAssignee(deps, {
			title: "  Write   docs ",
			assigneeId: "ada",
		});

		expect(task).toEqual({
			taskId: "task-1",
			title: "Write docs",
			assigneeId: "ada",
			status: "open",
			createdAt: now,
		});
		expect(await store.load("task-1")).toEqual(task);
	});

	it("rejects an invalid title before any I/O", async () => {
		const { deps, loadAssignee } = createDeps();

		await expect(
			createTaskForAssignee(deps, { title: " a ", assigneeId: "ada" }),
		).rejects.toMatchObject({ code: "tasks.invalid_title" });
		expect(loadAssignee).not.toHaveBeenCalled();
	});

	it("rejects unknown and unavailable assignees", async () => {
		const input = { title: "Write docs", assigneeId: "ada" };
		const unavailable = createDeps({ ...ada, canTakeTasks: false });

		await expect(
			createTaskForAssignee(createDeps(null).deps, input),
		).rejects.toMatchObject({ code: "tasks.assignee_not_found" });
		await expect(
			createTaskForAssignee(unavailable.deps, input),
		).rejects.toMatchObject({ code: "tasks.assignee_unavailable" });
		expect(await unavailable.store.list({})).toEqual([]);
	});
});
