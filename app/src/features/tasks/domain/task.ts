import { conflict, forbidden, validation } from "#/core/errors/app-error";

export const TASK_TITLE_MIN_LENGTH = 3;
export const TASK_TITLE_MAX_LENGTH = 80;

export type Task = {
	taskId: string;
	title: string;
	assigneeId: string;
	status: "open" | "done";
	createdAt: Date;
};

/**
 * The tasks slice's own view of a person. It is deliberately not the members slice's `Member`:
 * composition maps whatever owns people into this shape.
 */
export type Assignee = {
	assigneeId: string;
	displayName: string;
	canTakeTasks: boolean;
};

export function createTask(params: {
	taskId: string;
	title: string;
	assignee: Assignee;
	now: Date;
}): Task {
	const { assignee } = params;
	if (!assignee.canTakeTasks) {
		throw forbidden(
			`${assignee.displayName} cannot take tasks right now.`,
			"tasks.assignee_unavailable",
		);
	}
	return {
		taskId: params.taskId,
		title: parseTaskTitle(params.title),
		assigneeId: assignee.assigneeId,
		status: "open",
		createdAt: params.now,
	};
}

/** Returns the completed task; the caller persists it. */
export function completeTask(task: Task): Task {
	if (task.status === "done") {
		throw conflict("This task is already done.", "tasks.already_done");
	}
	return { ...task, status: "done" };
}

/** Returns the title with its whitespace normalized, or throws when its length is out of range. */
export function parseTaskTitle(value: string): string {
	const title = value.trim().replace(/\s+/g, " ");
	if (
		title.length < TASK_TITLE_MIN_LENGTH ||
		title.length > TASK_TITLE_MAX_LENGTH
	) {
		throw validation(
			`Title must be ${TASK_TITLE_MIN_LENGTH} to ${TASK_TITLE_MAX_LENGTH} characters long.`,
			"tasks.invalid_title",
		);
	}
	return title;
}
