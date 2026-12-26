import type { ComponentProps } from "react";
import { isMemberActive, type Member, MemberFilter } from "#/features/members";
import {
	type Assignee,
	CreateTaskForm,
	type Task,
	TaskList,
} from "#/features/tasks";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { tasksHref } from "./tasks-screen.search";

/** Composes two features. They know nothing about each other; the screen passes data between them. */
export function TasksScreen({
	tasks,
	members,
	selectedMemberId,
	createTask,
	completeTask,
}: {
	tasks: Task[];
	members: Member[];
	selectedMemberId?: string;
	createTask: ComponentProps<typeof CreateTaskForm>["createTask"];
	completeTask: ComponentProps<typeof TaskList>["completeTask"];
}) {
	const assignees: Assignee[] = members.map((member) => ({
		assigneeId: member.memberId,
		displayName: member.displayName,
		canTakeTasks: isMemberActive(member),
	}));

	return (
		<div className="space-y-8">
			<h1 className="text-3xl font-semibold tracking-tight">Tasks</h1>
			<Card>
				<CardHeader>
					<h2 className="font-semibold">New task</h2>
				</CardHeader>
				<CardContent>
					<CreateTaskForm assignees={assignees} createTask={createTask} />
				</CardContent>
			</Card>
			<div className="space-y-4">
				<MemberFilter
					members={members}
					selectedMemberId={selectedMemberId}
					hrefFor={tasksHref}
				/>
				<TaskList
					tasks={tasks}
					assignees={assignees}
					completeTask={completeTask}
				/>
			</div>
		</div>
	);
}
