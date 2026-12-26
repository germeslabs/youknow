import type { Assignee, Task } from "../domain/task";

export type InsertTaskFn = (task: Task) => Promise<void>;
export type UpdateTaskFn = (task: Task) => Promise<void>;
export type LoadTaskFn = (taskId: string) => Promise<Task | null>;
/** Newest first, optionally limited to one assignee. */
export type ListTasksFn = (filter: { assigneeId?: string }) => Promise<Task[]>;
/** Implemented in composition by mapping whichever slice owns people into `Assignee`. */
export type LoadAssigneeFn = (assigneeId: string) => Promise<Assignee | null>;

/** Function properties, so composition can pass members around unbound. */
export interface ITaskStore {
	insert: InsertTaskFn;
	update: UpdateTaskFn;
	load: LoadTaskFn;
	list: ListTasksFn;
}
