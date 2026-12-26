"use server";

import { revalidatePath } from "next/cache";
import { getApplication } from "#/composition/application";
import {
	submitCompleteTask,
	submitCreateTask,
} from "#/features/tasks/api/task-actions";

export async function createTaskAction(formData: FormData) {
	const result = await submitCreateTask(getApplication().tasks, formData);
	if (result.ok) revalidatePath("/");
	return result;
}

export async function completeTaskAction(taskId: string) {
	const result = await submitCompleteTask(getApplication().tasks, taskId);
	if (result.ok) revalidatePath("/");
	return result;
}
