import type { Task } from "../../domain/task";
import type { ListTasksFn as ListStoredTasksFn } from "../../ports/task-store";

export type ListTasksInput = { assigneeId?: string };
export type ListTasksFn = (input: ListTasksInput) => Promise<Task[]>;

/** Open tasks first; the store's newest-first order is kept within each group. */
export async function listTasks(
	deps: { listTasks: ListStoredTasksFn },
	input: ListTasksInput,
): Promise<Task[]> {
	const tasks = await deps.listTasks(input);
	return [
		...tasks.filter((task) => task.status === "open"),
		...tasks.filter((task) => task.status === "done"),
	];
}
