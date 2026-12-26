import type { SqliteDatabase } from "#/platform/sqlite/client";
import type { Task } from "../../domain/task";
import type { ITaskStore } from "../../ports/task-store";

type TaskRow = {
	task_id: string;
	title: string;
	assignee_id: string;
	status: Task["status"];
	created_at: number;
};

function toTask(row: TaskRow): Task {
	return {
		taskId: row.task_id,
		title: row.title,
		assigneeId: row.assignee_id,
		status: row.status,
		createdAt: new Date(row.created_at),
	};
}

export function createSqliteTaskStore(db: SqliteDatabase): ITaskStore {
	db.exec(`
		CREATE TABLE IF NOT EXISTS tasks (
			task_id TEXT PRIMARY KEY,
			title TEXT NOT NULL,
			assignee_id TEXT NOT NULL,
			status TEXT NOT NULL CHECK (status IN ('open', 'done')),
			created_at INTEGER NOT NULL
		)
	`);

	return {
		insert: async (task) => {
			db.prepare(
				"INSERT INTO tasks (task_id, title, assignee_id, status, created_at) VALUES (?, ?, ?, ?, ?)",
			).run(
				task.taskId,
				task.title,
				task.assigneeId,
				task.status,
				task.createdAt.getTime(),
			);
		},
		update: async (task) => {
			db.prepare(
				"UPDATE tasks SET title = ?, assignee_id = ?, status = ? WHERE task_id = ?",
			).run(task.title, task.assigneeId, task.status, task.taskId);
		},
		load: async (taskId) => {
			const row = db
				.prepare("SELECT * FROM tasks WHERE task_id = ?")
				.get(taskId) as TaskRow | undefined;
			return row ? toTask(row) : null;
		},
		list: async ({ assigneeId }) => {
			const rows = db
				.prepare(
					"SELECT * FROM tasks WHERE ?1 IS NULL OR assignee_id = ?1 ORDER BY created_at DESC",
				)
				.all(assigneeId ?? null) as TaskRow[];
			return rows.map(toTask);
		},
	};
}
