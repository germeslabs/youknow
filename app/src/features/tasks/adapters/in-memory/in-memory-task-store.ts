import type { Task } from "../../domain/task";
import type { ITaskStore } from "../../ports/task-store";

export function createInMemoryTaskStore(): ITaskStore {
	const tasks = new Map<string, Task>();

	return {
		insert: async (task) => {
			tasks.set(task.taskId, { ...task });
		},
		update: async (task) => {
			tasks.set(task.taskId, { ...task });
		},
		load: async (taskId) => {
			const task = tasks.get(taskId);
			return task ? { ...task } : null;
		},
		list: async ({ assigneeId }) =>
			[...tasks.values()]
				.filter((task) => !assigneeId || task.assigneeId === assigneeId)
				.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
				.map((task) => ({ ...task })),
	};
}
