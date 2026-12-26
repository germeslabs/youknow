// Runs alert.sh against a local server that plays both the site and Telegram. `node --test deploy/`
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("alert.sh", import.meta.url));
let server;
let folder;
let health;
let messages;
let telegramWorks;

before(async () => {
	server = createServer(async (request, response) => {
		if (request.url === "/api/health") {
			response.statusCode = health ? 200 : 500;
			response.end(JSON.stringify(health));
			return;
		}
		let body = "";
		for await (const part of request) body += part;
		if (telegramWorks) messages.push(new URLSearchParams(body).get("text"));
		else response.statusCode = 500;
		response.end();
	});
	await new Promise((done) => server.listen(0, "127.0.0.1", done));
});
after(() => server.close());
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "alert-"));
	writeFileSync(join(folder, "alert.env"), "TELEGRAM_BOT_TOKEN=token\nTELEGRAM_CHAT_ID=1\n");
	messages = [];
	telegramWorks = true;
	health = { status: "ok", workerSilentSeconds: null, eventsBehindSeconds: null, workerProblems: [] };
});

const run = () =>
	new Promise((done) => {
		const address = `http://127.0.0.1:${server.address().port}`;
		const env = {
			...process.env,
			NO_PROXY: "127.0.0.1",
			no_proxy: "127.0.0.1",
			ALERT_ENV: join(folder, "alert.env"),
			ALERT_STATE: folder,
			ALERT_URL: `${address}/api/health`,
			TELEGRAM_API: address,
		};
		execFile("bash", [script], { env }, (error) => done(error?.code ?? 0));
	});

/** As if the last check had been this long ago. The file of a problem that still lasts holds no time. */
const age = (seconds) => {
	for (const name of readdirSync(join(folder, "problems"))) {
		const file = join(folder, "problems", name);
		const time = readFileSync(file, "utf8");
		if (time) writeFileSync(file, String(Number(time) - seconds));
	}
};

test("says nothing while all is well or the worker has never run", async () => {
	assert.equal(await run(), 0);
	health.workerSilentSeconds = 179;
	assert.equal(await run(), 0);
	assert.deepEqual(messages, []);
});

test("sends one message when a problem appears and one when it has been gone for 5 minutes", async () => {
	health.workerProblems = ["gas_low", "settlement_late"];
	await run();
	await run();
	assert.equal(messages.length, 1);
	assert.match(messages[0], /new problem: gas_low settlement_late\. What to do: https:/);

	health.workerProblems = ["gas_low"];
	await run();
	age(290);
	await run();
	assert.equal(messages.length, 1);
	age(10);
	await run();
	assert.deepEqual(messages.slice(1), ["youknow worker, problem is gone: settlement_late."]);
});

test("reports a silent worker, and that it is back", async () => {
	health.workerSilentSeconds = 180;
	await run();
	assert.match(messages[0], /new problem: worker_silent\./);
	health.workerSilentSeconds = 2;
	await run();
	age(300);
	await run();
	assert.match(messages[1], /gone: worker_silent/);
});

test("tries again when Telegram did not take the message", async () => {
	health.workerProblems = ["gas_low"];
	telegramWorks = false;
	assert.notEqual(await run(), 0);
	telegramWorks = true;
	assert.equal(await run(), 0);
	assert.equal(messages.length, 1);
});

test("reports a silent site once, and keeps the problems of the worker as they were", async () => {
	health.workerProblems = ["gas_low"];
	await run();
	const working = health;
	health = undefined;
	writeFileSync(join(folder, "down-since"), "1");
	await run();
	await run();
	assert.equal(messages.length, 2);
	assert.match(messages[1], /has not answered/);
	health = working;
	await run();
	assert.deepEqual(messages.slice(2), ["youknow: the site is back."]);
});

for (const [name, workerProblems] of [
	["missing", undefined],
	["not a list", "gas_low"],
	["a list of something else", [{ code: "gas_low" }]],
]) {
	test(`does not call a problem gone while the list is ${name}`, async () => {
		health.workerProblems = ["gas_low"];
		await run();
		health.workerProblems = workerProblems;
		await run();
		age(300);
		await run();
		health.workerProblems = ["gas_low"];
		await run();
		assert.equal(messages.length, 1);
	});
}

test("does not call the worker back while its silence is unknown", async () => {
	health.workerSilentSeconds = 180;
	await run();
	health.workerSilentSeconds = undefined;
	await run();
	age(300);
	await run();
	assert.equal(messages.length, 1);
});

test("counts the 5 minutes from the first answer without the problem, not from the outage before it", async () => {
	health.workerProblems = ["gas_low"];
	await run();
	const working = health;
	health = undefined;
	await run();
	age(600);
	health = { ...working, workerProblems: [] };
	await run();
	assert.equal(messages.length, 1);
	age(300);
	await run();
	assert.deepEqual(messages.slice(1), ["youknow worker, problem is gone: gas_low."]);
});

test("starts the 5 minutes again when the problem comes back", async () => {
	health.workerProblems = ["gas_low"];
	await run();
	health.workerProblems = [];
	await run();
	age(299);
	health.workerProblems = ["gas_low"];
	await run();
	health.workerProblems = [];
	await run();
	age(290);
	await run();
	assert.equal(messages.length, 1);
});
