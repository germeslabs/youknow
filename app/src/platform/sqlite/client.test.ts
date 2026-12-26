import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createSqliteDatabase } from "./client";

it("creates missing folders and lets two connections share one file", () => {
	const folder = mkdtempSync(join(tmpdir(), "youknow-"));
	const path = join(folder, "data", "app.sqlite");
	const writer = createSqliteDatabase(path);
	const reader = createSqliteDatabase(path);
	try {
		writer.exec("CREATE TABLE t (n INTEGER); INSERT INTO t VALUES (1);");
		expect(reader.prepare("SELECT n FROM t").get()).toMatchObject({ n: 1 });
	} finally {
		writer.close();
		reader.close();
		rmSync(folder, { recursive: true });
	}
});
