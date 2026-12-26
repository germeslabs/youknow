import {
	type ActionResult,
	toActionResult,
} from "#/core/actions/action-result";
import type { CompleteTaskFn } from "../usecases/complete-task/complete-task";
import type { CreateTaskFn } from "../usecases/create-task/create-task";
import { parseCreateTaskInput } from "./dto/task.dto";

/** Form input to use case. `src/app/actions.ts` exposes these as Server Actions. */
export function submitCreateTask(
	deps: { createTask: CreateTaskFn },
	formData: FormData,
): Promise<ActionResult> {
	return toActionResult(async () =>
		deps.createTask(parseCreateTaskInput(Object.fromEntries(formData))),
	);
}

export function submitCompleteTask(
	deps: { completeTask: CompleteTaskFn },
	taskId: unknown,
): Promise<ActionResult> {
	// A Server Action is a public endpoint, so its arguments are untrusted despite their types.
	return toActionResult(async () =>
		deps.completeTask({ taskId: String(taskId) }),
	);
}
