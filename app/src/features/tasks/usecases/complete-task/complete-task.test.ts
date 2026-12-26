import { expect, it } from "vitest";
import { createInMemoryTaskStore } from "../../adapters/in-memory/in-memory-task-store";
import { completeTaskById } from "./complete-task";

it("completes an open task once", async () => {
	const store = createInMemoryTaskStore();
	const deps = { loadTask: store.load, updateTask: store.update };
	await store.insert({
		taskId: "task-1",
		title: "Write docs",
		assigneeId: "ada",
		status: "open",
		createdAt: new Date("2026-01-01T00:00:00Z"),
	});

	await completeTaskById(deps, { taskId: "task-1" });

	expect(await store.load("task-1")).toMatchObject({ status: "done" });
	await expect(
		completeTaskById(deps, { taskId: "task-1" }),
	).rejects.toMatchObject({ code: "tasks.already_done" });
	await expect(
		completeTaskById(deps, { taskId: "missing" }),
	).rejects.toMatchObject({ code: "tasks.not_found" });
});
