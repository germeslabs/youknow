import { expect, it, vi } from "vitest";
import { forbidden } from "#/core/errors/app-error";
import type { Task } from "../domain/task";
import { handleCreateTask } from "./task-routes";

const task: Task = {
	taskId: "task-1",
	title: "Write docs",
	assigneeId: "ada",
	status: "open",
	createdAt: new Date("2026-01-01T00:00:00Z"),
};

const post = (body: string) =>
	new Request("http://localhost/api/tasks", { method: "POST", body });
const validBody = JSON.stringify({ title: "Write docs", assigneeId: "ada" });

it("responds with the created task", async () => {
	const response = await handleCreateTask(
		{ createTask: async () => task },
		post(validBody),
	);

	expect(response.status).toBe(201);
	expect(await response.json()).toEqual({
		task: { ...task, createdAt: "2026-01-01T00:00:00.000Z" },
	});
});

it("rejects malformed input without calling the use case", async () => {
	const createTask = vi.fn();

	for (const body of ["not json", "{}"]) {
		const response = await handleCreateTask({ createTask }, post(body));
		expect(response.status).toBe(400);
	}
	expect(createTask).not.toHaveBeenCalled();
});

it("maps expected errors to a status and hides unexpected ones", async () => {
	const respondTo = (error: Error) =>
		handleCreateTask(
			{ createTask: () => Promise.reject(error) },
			post(validBody),
		);
	const log = vi.spyOn(console, "error").mockImplementation(() => {});

	const expected = await respondTo(forbidden("Away.", "tasks.away"));
	expect(expected.status).toBe(403);
	expect(await expected.json()).toEqual({
		error: { code: "tasks.away", message: "Away." },
	});

	const unexpected = await respondTo(new Error("secret table name"));
	expect(unexpected.status).toBe(500);
	expect(await unexpected.text()).not.toContain("secret");
	expect(log).toHaveBeenCalledOnce();
});
