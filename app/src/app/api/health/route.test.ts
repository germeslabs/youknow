import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@youknow/shared/db";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

it("reports that a variable is set without exposing its value", async () => {
	vi.stubEnv("DEPLOY_CHECK", "some-value");

	expect(await GET().json()).toMatchObject({
		status: "ok",
		deployCheck: true,
	});
});

it("shows how long the slowest loop is silent and how far events are behind, and which problems are open", async () => {
	const path = join(mkdtempSync(join(tmpdir(), "health-")), "app.sqlite");
	vi.stubEnv("DATA_STORE", "sqlite");
	vi.stubEnv("SQLITE_PATH", path);
	vi.useFakeTimers({ now: 1_000_000 });

	expect(await GET().json()).toEqual({
		status: "ok",
		deployCheck: false,
		workerSilentSeconds: null,
		eventsBehindSeconds: null,
		workerProblems: [],
	});

	const db = openDatabase(path);
	db.exec(`INSERT INTO worker_status (name, updated_at)
		VALUES ('lease', 1000), ('payments_ready', 2000), ('relayer', 990000), ('events', 940000)`);
	db.exec(`INSERT INTO worker_problems VALUES ('gas_low', '0xaa', 1, NULL),
		('gas_low', '0xbb', 1, NULL), ('rpc_behind', '0xaa', 1, 2)`);
	db.exec("INSERT INTO cursors VALUES (84532, '0x', 1, 700)");
	db.close();
	expect(await GET().json()).toMatchObject({
		status: "ok",
		workerSilentSeconds: 60,
		eventsBehindSeconds: 300,
		workerProblems: ["gas_low"],
	});
});

it("fails when the database cannot be read", () => {
	const path = join(mkdtempSync(join(tmpdir(), "health-")), "app.sqlite");
	writeFileSync(
		path,
		"not a database, but long enough to have a header".repeat(20),
	);
	vi.stubEnv("DATA_STORE", "sqlite");
	vi.stubEnv("SQLITE_PATH", path);

	expect(() => GET()).toThrow();
});
