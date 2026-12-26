import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { openDatabase } from "../src/db";

it("creates missing folders and keeps the data when a second process opens the file", () => {
	const folder = mkdtempSync(join(tmpdir(), "youknow-"));
	const path = join(folder, "data", "app.sqlite");
	const worker = openDatabase(path);
	worker.exec("INSERT INTO worker_status (name, updated_at) VALUES ('events', 1)");
	const site = openDatabase(path);
	try {
		expect(site.prepare("SELECT name, updated_at FROM worker_status").all()).toMatchObject([
			{ name: "events", updated_at: 1 },
		]);
	} finally {
		worker.close();
		site.close();
		rmSync(folder, { recursive: true });
	}
});
