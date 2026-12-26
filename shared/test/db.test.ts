import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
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

it("lets several processes create the same new file at once", async () => {
	const folder = mkdtempSync(join(tmpdir(), "youknow-"));
	const module = new URL("../src/db/index.ts", import.meta.url).href;
	const open = `import(${JSON.stringify(module)}).then((db) => db.openDatabase(process.argv[1]))`;
	try {
		for (let round = 0; round < 5; round++) {
			const path = join(folder, `${round}.sqlite`);
			const processes = Array.from({ length: 4 }, () => promisify(execFile)(process.execPath, ["-e", open, path]));
			await Promise.all(processes);
		}
	} finally {
		rmSync(folder, { recursive: true });
	}
}, 30_000);
