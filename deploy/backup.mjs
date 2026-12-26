// Copies the live database every 10 minutes and keeps the copies for 24 hours. Runs in the `backup` container.
import { chmodSync, existsSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { backup, DatabaseSync } from "node:sqlite";

const SOURCE = process.env.SQLITE_PATH;
const DIR = process.env.BACKUP_DIR ?? "/backups";
const EVERY_MS = 10 * 60 * 1000;
const KEEP_MS = 24 * 60 * 60 * 1000;

process.umask(0o077); // copies hold unrevealed forecasts

async function copyOnce() {
	if (!existsSync(SOURCE)) return console.log("no database yet");
	const partial = `${DIR}/partial.sqlite`;
	rmSync(partial, { force: true });

	const live = new DatabaseSync(SOURCE);
	try {
		// SQLite's own backup includes the writes that are still in the -wal file. A plain file copy would not.
		await backup(live, partial);
	} finally {
		live.close();
	}

	const copy = new DatabaseSync(partial);
	try {
		copy.exec("PRAGMA journal_mode = DELETE"); // one self-contained file
		const { quick_check: result } = copy.prepare("PRAGMA quick_check").get();
		if (result !== "ok") throw new Error(`damaged copy: ${result}`);
	} finally {
		copy.close();
	}

	const name = `app-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}Z.sqlite`;
	chmodSync(partial, 0o600);
	renameSync(partial, `${DIR}/${name}`);
	console.log(`saved ${name}`);

	// Only after a good copy, so a failing backup never deletes the last ones.
	for (const file of readdirSync(DIR)) {
		const path = `${DIR}/${file}`;
		if (/^app-.*\.sqlite$/.test(file) && Date.now() - statSync(path).mtimeMs > KEEP_MS) rmSync(path);
	}
}

do {
	try {
		await copyOnce();
	} catch (error) {
		console.error("backup failed:", error);
		if (process.argv.includes("--once")) process.exitCode = 1;
	}
	if (process.argv.includes("--once")) break;
	await sleep(EVERY_MS);
} while (true);
