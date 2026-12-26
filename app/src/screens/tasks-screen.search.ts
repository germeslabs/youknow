import { z } from "zod";

/** Bad URL input is dropped rather than shown as an error. */
export const tasksSearchSchema = z.object({
	assignee: z.string().min(1).max(100).optional().catch(undefined),
});

export function tasksHref(assignee?: string): string {
	return assignee ? `/?${new URLSearchParams({ assignee })}` : "/";
}
