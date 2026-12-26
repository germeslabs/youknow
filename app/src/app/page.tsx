import { getApplication } from "#/composition/application";
import { TasksScreen } from "#/screens/tasks-screen";
import { tasksSearchSchema } from "#/screens/tasks-screen.search";
import { completeTaskAction, createTaskAction } from "./actions";

export default async function Page({ searchParams }: PageProps<"/">) {
	const { assignee } = tasksSearchSchema.parse(await searchParams);
	const { members, tasks } = getApplication();
	const [memberList, taskList] = await Promise.all([
		members.listMembers(),
		tasks.listTasks({ assigneeId: assignee }),
	]);

	return (
		<TasksScreen
			tasks={taskList}
			members={memberList}
			selectedMemberId={assignee}
			createTask={createTaskAction}
			completeTask={completeTaskAction}
		/>
	);
}
