import { notFound } from "#/core/errors/app-error";
import type { IClock } from "#/core/ports/clock";
import type { GenerateIdFn } from "#/core/ports/id-generator";
import { createTask, parseTaskTitle, type Task } from "../../domain/task";
import type { InsertTaskFn, LoadAssigneeFn } from "../../ports/task-store";

export type CreateTaskInput = { title: string; assigneeId: string };
export type CreateTaskFn = (input: CreateTaskInput) => Promise<Task>;

export async function createTaskForAssignee(
	deps: {
		loadAssignee: LoadAssigneeFn;
		insertTask: InsertTaskFn;
		clock: IClock;
		generateId: GenerateIdFn;
	},
	input: CreateTaskInput,
): Promise<Task> {
	const title = parseTaskTitle(input.title);

	const assignee = await deps.loadAssignee(input.assigneeId);
	if (!assignee) {
		throw notFound("Assignee not found.", "tasks.assignee_not_found");
	}

	const task = createTask({
		taskId: deps.generateId("task"),
		title,
		assignee,
		now: deps.clock.now(),
	});
	await deps.insertTask(task);
	return task;
}
