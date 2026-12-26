import { DatabaseSync } from "node:sqlite";
import { openJournal } from "#/wallet/storage";
import { migrations } from "#/wallet/storage/schema";
import { advanceTo, buyer, entry, now, open, payment, profile, type Step, unwrap } from "./support";

/** A process of its own for `processes.test.ts`: it does one thing to the journal and dies or ends. */
const [path = "", action = "", step = ""] = process.argv.slice(2);

/** Nothing of the process runs after this: no `close`, no `finally`. */
const crash = () => process.kill(process.pid, "SIGKILL");
const say = (text: string) => process.stdout.write(`${text}\n`);

if (action === "crash") {
  const id = await advanceTo(open(path), step as Step);
  process.stdout.write(`${id}\n`, crash);
} else if (action === "migrate") {
  const db = new DatabaseSync(path);
  // A small cache makes SQLite write pages before the commit, so that an unfinished transaction is left on the disk.
  db.exec("PRAGMA cache_size = 1; PRAGMA cache_spill = 1; BEGIN EXCLUSIVE");
  db.exec(migrations[0] ?? "");
  db.exec(`CREATE TABLE filler AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
           SELECT randomblob(500) FROM n`);
  crash();
} else if (action === "buy") {
  // A service that starts, tries to buy and stops. Others do the same at this moment.
  const journal = unwrap(
    openJournal({ path, mayCreate: true, clock: { now: () => now }, lockTimeoutMs: 30_000 }),
  );
  unwrap(await journal.recover());
  const { operation, isNew } = unwrap(await journal.reserve({ profile, entry, buyer }));
  if (isNew) {
    unwrap(await journal.recordChecked(operation.operationId, payment));
    unwrap(await journal.advance(operation.operationId, "checked", "awaiting_consent"));
    unwrap(await journal.advance(operation.operationId, "awaiting_consent", "submitted"));
  }
  journal.close();
  say(isNew ? "submitted" : operation.state);
}
