import { z } from "zod";
import { validation } from "#/core/errors/app-error";
import type { Task } from "../../domain/task";
import type { CreateTaskInput } from "../../usecases/create-task/create-task";

/** Checks the shape of untrusted input. Business rules, such as title length, stay in the domain. */
const createTaskBodySchema = z.object({
	title: z.string(),
	assigneeId: z.string().min(1),
});

export function parseCreateTaskInput(raw: unknown): CreateTaskInput {
	const result = createTaskBodySchema.safeParse(raw);
	if (!result.success) throw validation("Provide a title and an assignee.");
	return result.data;
}

export type TaskDto = Omit<Task, "createdAt"> & { createdAt: string };

export function presentTask(task: Task): TaskDto {
	return {
		taskId: task.taskId,
		title: task.title,
		assigneeId: task.assigneeId,
		status: task.status,
		createdAt: task.createdAt.toISOString(),
	};
}
