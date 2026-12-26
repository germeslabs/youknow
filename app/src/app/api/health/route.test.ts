import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => vi.unstubAllEnvs());

it("reports that a variable is set without exposing its value", async () => {
	vi.stubEnv("DEPLOY_CHECK", "some-value");

	expect(await GET().json()).toEqual({ status: "ok", deployCheck: true });
});

it("answers when the database can be read", async () => {
	vi.stubEnv("DATA_STORE", "sqlite");
	vi.stubEnv(
		"SQLITE_PATH",
		join(mkdtempSync(join(tmpdir(), "health-")), "app.sqlite"),
	);

	expect(await GET().json()).toMatchObject({ status: "ok" });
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
