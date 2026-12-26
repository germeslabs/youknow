import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@youknow/shared/db";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const markets = vi.hoisted((): { chainId: number; market: string }[] => []);
vi.mock("@youknow/shared", async (original) => ({
	...(await original<typeof import("@youknow/shared")>()),
	deployments: { current: undefined, all: markets },
}));

afterEach(() => {
	markets.length = 0;
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

it("reports that a variable is set without exposing its value", async () => {
	vi.stubEnv("DEPLOY_CHECK", "some-value");

	expect(await (await GET()).json()).toMatchObject({
		status: "ok",
		deployCheck: true,
	});
});

it("shows how long the slowest loop is silent and how far events are behind, and which problems are open", async () => {
	const path = join(mkdtempSync(join(tmpdir(), "health-")), "app.sqlite");
	vi.stubEnv("DATA_STORE", "sqlite");
	vi.stubEnv("SQLITE_PATH", path);
	vi.useFakeTimers({ now: 1_000_000 });

	expect(await (await GET()).json()).toEqual({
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
	db.exec("INSERT INTO cursors VALUES (84532, '0xa', 1, 700)");
	const behind = async () =>
		(await (await GET()).json()).eventsBehindSeconds as unknown;
	expect(await behind()).toBeNull();
	markets.push({ chainId: 84532, market: "0xa" });
	expect(await (await GET()).json()).toMatchObject({
		status: "ok",
		workerSilentSeconds: 60,
		eventsBehindSeconds: 300,
		workerProblems: ["gas_low"],
	});

	// A second market makes the data incomplete until it was read once: without a row, then with an unfinished one.
	markets.push({ chainId: 84532, market: "0xb" });
	expect(await behind()).toBeNull();
	db.exec("INSERT INTO cursors VALUES (84532, '0xb', 1, NULL)");
	expect(await behind()).toBeNull();
	db.exec("UPDATE cursors SET caught_up_to = 600 WHERE market = '0xb'");
	expect(await behind()).toBe(400);
	db.close();
});

it("fails when the database cannot be read", async () => {
	const path = join(mkdtempSync(join(tmpdir(), "health-")), "app.sqlite");
	writeFileSync(
		path,
		"not a database, but long enough to have a header".repeat(20),
	);
	vi.stubEnv("DATA_STORE", "sqlite");
	vi.stubEnv("SQLITE_PATH", path);

	await expect(GET()).rejects.toThrow();
});
