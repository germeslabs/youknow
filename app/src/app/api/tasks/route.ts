import { getApplication } from "#/composition/application";
import {
	handleCreateTask,
	handleListTasks,
} from "#/features/tasks/api/task-routes";

export function GET(request: Request) {
	return handleListTasks(getApplication().tasks, request);
}

export function POST(request: Request) {
	return handleCreateTask(getApplication().tasks, request);
}
