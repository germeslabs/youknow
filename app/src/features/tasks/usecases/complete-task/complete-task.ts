import { notFound } from "#/core/errors/app-error";
import { completeTask, type Task } from "../../domain/task";
import type { LoadTaskFn, UpdateTaskFn } from "../../ports/task-store";

export type CompleteTaskInput = { taskId: string };
export type CompleteTaskFn = (input: CompleteTaskInput) => Promise<Task>;

export async function completeTaskById(
	deps: { loadTask: LoadTaskFn; updateTask: UpdateTaskFn },
	input: CompleteTaskInput,
): Promise<Task> {
	const current = await deps.loadTask(input.taskId);
	if (!current) throw notFound("Task not found.", "tasks.not_found");

	const task = completeTask(current);
	await deps.updateTask(task);
	return task;
}
