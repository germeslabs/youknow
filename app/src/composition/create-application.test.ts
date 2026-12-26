import { expect, it } from "vitest";
import { createInMemoryMemberDirectory } from "#/features/members/adapters/in-memory/in-memory-member-directory";
import { createInMemoryTaskStore } from "#/features/tasks/adapters/in-memory/in-memory-task-store";
import { createApplication } from "./create-application";
import { demoMembers } from "./demo-members";

it("runs a task through both slices and maps members into assignees", async () => {
	let sequence = 0;
	const { tasks } = createApplication({
		taskStore: createInMemoryTaskStore(),
		memberDirectory: createInMemoryMemberDirectory(demoMembers),
		clock: { now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, sequence)) },
		generateId: (prefix) => `${prefix}-${++sequence}`,
	});

	const first = await tasks.createTask({ title: "First", assigneeId: "ada" });
	await tasks.createTask({ title: "Second", assigneeId: "grace" });
	await tasks.createTask({ title: "Third", assigneeId: "ada" });
	await tasks.completeTask({ taskId: first.taskId });

	const titles = async (assigneeId?: string) =>
		(await tasks.listTasks({ assigneeId })).map((task) => task.title);
	expect(await titles()).toEqual(["Third", "Second", "First"]);
	expect(await titles("ada")).toEqual(["Third", "First"]);

	// Alan is away in the members slice, so the tasks slice sees an unavailable assignee.
	await expect(
		tasks.createTask({ title: "Fourth", assigneeId: "alan" }),
	).rejects.toMatchObject({ code: "tasks.assignee_unavailable" });
});
