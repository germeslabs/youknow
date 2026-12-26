import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import { createWorkerStatus } from "./sqlite-worker-status";

it("needs a worker that could send a payment in the last minute, not only a running loop", () => {
	const db = openDatabase();
	const at = (time: number) =>
		createWorkerStatus(db, { now: () => new Date(time) }).canSendPayments();
	const beat = db.prepare(
		"INSERT INTO worker_status (name, updated_at) VALUES (?, 1000)",
	);

	beat.run("relayer");
	expect(at(1000)).toBe(false);
	beat.run("payments_ready");
	expect(at(61_000)).toBe(true);
	expect(at(61_001)).toBe(false);
});
