"use client";

import { type FormEvent, useState, useTransition } from "react";
import type { ActionResult } from "#/core/actions/action-result";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { Assignee } from "../domain/task";

export function CreateTaskForm({
	assignees,
	createTask,
}: {
	assignees: Assignee[];
	createTask: (formData: FormData) => Promise<ActionResult>;
}) {
	const [error, setError] = useState<string>();
	const [isPending, startTransition] = useTransition();

	// `onSubmit` rather than `<form action>`: React resets the latter even when the action fails.
	function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = event.currentTarget;
		startTransition(async () => {
			const result = await createTask(new FormData(form));
			setError(result.ok ? undefined : result.message);
			if (result.ok) form.reset();
		});
	}

	return (
		<form onSubmit={handleSubmit} className="space-y-3">
			<div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
				<div className="space-y-2">
					<Label htmlFor="task-title">Title</Label>
					<Input
						id="task-title"
						name="title"
						required
						placeholder="What needs to be done?"
						aria-invalid={error ? true : undefined}
						aria-describedby={error ? "task-error" : undefined}
					/>
				</div>
				<div className="space-y-2">
					<Label htmlFor="task-assignee">Assignee</Label>
					<NativeSelect id="task-assignee" name="assigneeId">
						{assignees.map((assignee) => (
							<option
								key={assignee.assigneeId}
								value={assignee.assigneeId}
								disabled={!assignee.canTakeTasks}
							>
								{assignee.displayName}
							</option>
						))}
					</NativeSelect>
				</div>
				<Button type="submit" disabled={isPending}>
					{isPending ? "Adding…" : "Add task"}
				</Button>
			</div>
			{error && (
				<p id="task-error" role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
		</form>
	);
}
