import { validation } from "#/core/errors/app-error";
import { toErrorResponse } from "#/platform/http/error-response";
import type { CreateTaskFn } from "../usecases/create-task/create-task";
import type { ListTasksFn } from "../usecases/list-tasks/list-tasks";
import { parseCreateTaskInput, presentTask } from "./dto/task.dto";

/** HTTP to use case. `src/app/api/tasks/route.ts` exposes these as Route Handlers. */
export async function handleListTasks(
	deps: { listTasks: ListTasksFn },
	request: Request,
): Promise<Response> {
	try {
		const assigneeId =
			new URL(request.url).searchParams.get("assignee") ?? undefined;
		const tasks = await deps.listTasks({ assigneeId });
		return Response.json({ tasks: tasks.map(presentTask) });
	} catch (error) {
		return toErrorResponse(error);
	}
}

export async function handleCreateTask(
	deps: { createTask: CreateTaskFn },
	request: Request,
): Promise<Response> {
	try {
		const body: unknown = await request.json().catch(() => {
			throw validation("Request body must be valid JSON.");
		});
		const task = await deps.createTask(parseCreateTaskInput(body));
		return Response.json({ task: presentTask(task) }, { status: 201 });
	} catch (error) {
		return toErrorResponse(error);
	}
}
