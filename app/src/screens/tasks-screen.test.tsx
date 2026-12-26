// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "#/core/actions/action-result";
import type { Member } from "#/features/members";
import type { Task } from "#/features/tasks";
import { TasksScreen } from "./tasks-screen";
import { tasksSearchSchema } from "./tasks-screen.search";

afterEach(cleanup);

const members: Member[] = [
	{ memberId: "ada", displayName: "Ada", status: "active" },
	{ memberId: "alan", displayName: "Alan", status: "away" },
];
const task: Task = {
	taskId: "task-1",
	title: "Write docs",
	assigneeId: "ada",
	status: "open",
	createdAt: new Date("2026-01-01T00:00:00Z"),
};

function renderScreen(result: ActionResult = { ok: true }) {
	const createTask = vi.fn(async (_: FormData) => result);
	const completeTask = vi.fn(async (_: string) => result);
	render(
		<TasksScreen
			tasks={[task]}
			members={members}
			selectedMemberId="ada"
			createTask={createTask}
			completeTask={completeTask}
		/>,
	);
	return { createTask, completeTask };
}

function submitTitle(title: string) {
	const input = screen.getByLabelText<HTMLInputElement>("Title");
	fireEvent.change(input, { target: { value: title } });
	fireEvent.click(screen.getByRole("button", { name: "Add task" }));
	return input;
}

describe("TasksScreen", () => {
	it("passes member data from one feature to the other", () => {
		renderScreen();

		const list = screen.getByRole("list", { name: "Tasks" });
		expect(within(list).getByText("Ada")).toBeTruthy();
		expect(
			screen.getByRole<HTMLOptionElement>("option", { name: "Alan" }).disabled,
		).toBe(true);
		const selected = screen.getByRole("link", { name: "Ada" });
		expect(selected.getAttribute("href")).toBe("/?assignee=ada");
		expect(selected.getAttribute("aria-current")).toBe("page");
	});

	it("submits a new task and clears the form", async () => {
		const { createTask } = renderScreen();

		const input = submitTitle("Ship it");

		await waitFor(() => expect(input.value).toBe(""));
		expect(Object.fromEntries(createTask.mock.calls[0]?.[0] ?? [])).toEqual({
			title: "Ship it",
			assigneeId: "ada",
		});
	});

	it("shows a rejected submission and keeps the draft", async () => {
		renderScreen({
			ok: false,
			code: "tasks.invalid_title",
			message: "Too short.",
		});

		const input = submitTitle("a");

		expect((await screen.findByRole("alert")).textContent).toBe("Too short.");
		expect(input.value).toBe("a");
	});

	it("completes a task", async () => {
		const { completeTask } = renderScreen();

		fireEvent.click(
			screen.getByRole("button", { name: "Complete Write docs" }),
		);

		await waitFor(() => expect(completeTask).toHaveBeenCalledWith("task-1"));
	});
});

it("drops invalid search params", () => {
	expect(tasksSearchSchema.parse({ assignee: ["a", "b"] })).toEqual({});
	expect(tasksSearchSchema.parse({ assignee: "ada" })).toEqual({
		assignee: "ada",
	});
});
