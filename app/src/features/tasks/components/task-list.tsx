import type { ActionResult } from "#/core/actions/action-result";
import type { Assignee, Task } from "../domain/task";
import { CompleteTaskButton } from "./complete-task-button";

export function TaskList({
	tasks,
	assignees,
	completeTask,
}: {
	tasks: Task[];
	assignees: Assignee[];
	completeTask: (taskId: string) => Promise<ActionResult>;
}) {
	if (tasks.length === 0) {
		return (
			<p className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">
				No tasks yet.
			</p>
		);
	}

	const nameById = new Map(
		assignees.map((assignee) => [assignee.assigneeId, assignee.displayName]),
	);

	return (
		<ul aria-label="Tasks" className="divide-y rounded-xl border bg-card">
			{tasks.map((task) => (
				<li
					key={task.taskId}
					className="flex items-center justify-between gap-4 px-4 py-3"
				>
					<div>
						<p
							className={
								task.status === "done"
									? "text-muted-foreground line-through"
									: undefined
							}
						>
							{task.title}
						</p>
						<p className="text-sm text-muted-foreground">
							{nameById.get(task.assigneeId) ?? "Unknown assignee"}
						</p>
					</div>
					{task.status === "done" ? (
						<span className="text-sm text-muted-foreground">Done</span>
					) : (
						<CompleteTaskButton
							taskId={task.taskId}
							title={task.title}
							completeTask={completeTask}
						/>
					)}
				</li>
			))}
		</ul>
	);
}
