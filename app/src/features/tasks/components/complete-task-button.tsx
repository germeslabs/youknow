"use client";

import { useState, useTransition } from "react";
import type { ActionResult } from "#/core/actions/action-result";
import { Button } from "@/components/ui/button";

export function CompleteTaskButton({
	taskId,
	title,
	completeTask,
}: {
	taskId: string;
	title: string;
	completeTask: (taskId: string) => Promise<ActionResult>;
}) {
	const [error, setError] = useState<string>();
	const [isPending, startTransition] = useTransition();

	function handleClick() {
		startTransition(async () => {
			const result = await completeTask(taskId);
			setError(result.ok ? undefined : result.message);
		});
	}

	return (
		<div className="flex items-center gap-3">
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
			<Button
				variant="outline"
				size="sm"
				disabled={isPending}
				onClick={handleClick}
				aria-label={`Complete ${title}`}
			>
				Complete
			</Button>
		</div>
	);
}
