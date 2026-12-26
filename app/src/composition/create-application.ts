import type { IClock } from "#/core/ports/clock";
import type { GenerateIdFn } from "#/core/ports/id-generator";
import { isMemberActive, type Member } from "#/features/members/domain/member";
import type { IMemberDirectory } from "#/features/members/ports/member-directory";
import { listMembers } from "#/features/members/usecases/list-members/list-members";
import type {
	ITaskStore,
	LoadAssigneeFn,
} from "#/features/tasks/ports/task-store";
import {
	type CompleteTaskFn,
	completeTaskById,
} from "#/features/tasks/usecases/complete-task/complete-task";
import {
	type CreateTaskFn,
	createTaskForAssignee,
} from "#/features/tasks/usecases/create-task/create-task";
import {
	type ListTasksFn,
	listTasks,
} from "#/features/tasks/usecases/list-tasks/list-tasks";

export type Application = {
	members: { listMembers: () => Promise<Member[]> };
	tasks: {
		createTask: CreateTaskFn;
		completeTask: CompleteTaskFn;
		listTasks: ListTasksFn;
	};
};

/** Binds use cases to adapters. Slices meet only here; neither imports the other. */
export function createApplication(deps: {
	taskStore: ITaskStore;
	memberDirectory: IMemberDirectory;
	clock: IClock;
	generateId: GenerateIdFn;
}): Application {
	const { taskStore, memberDirectory, clock, generateId } = deps;

	// Anti-corruption mapping: tasks never sees the members slice's `Member`.
	const loadAssignee: LoadAssigneeFn = async (assigneeId) => {
		const member = await memberDirectory.load(assigneeId);
		return member
			? {
					assigneeId: member.memberId,
					displayName: member.displayName,
					canTakeTasks: isMemberActive(member),
				}
			: null;
	};

	return {
		members: {
			listMembers: () => listMembers({ listMembers: memberDirectory.list }),
		},
		tasks: {
			createTask: (input) =>
				createTaskForAssignee(
					{ loadAssignee, insertTask: taskStore.insert, clock, generateId },
					input,
				),
			completeTask: (input) =>
				completeTaskById(
					{ loadTask: taskStore.load, updateTask: taskStore.update },
					input,
				),
			listTasks: (input) => listTasks({ listTasks: taskStore.list }, input),
		},
	};
}
