import type { SqliteDatabase } from "@youknow/shared/db";
import type { RoundRequests } from "../ports/round-requests";

export function createSqliteRoundRequests(db: SqliteDatabase): RoundRequests {
  const insert = db.prepare(
    `INSERT INTO round_requests (id, chain_id, market, template, start, state, created_at)
     VALUES (?, ?, ?, ?, ?, 'queued', ?)`,
  );
  const selectQueued = db.prepare(
    `SELECT id, chain_id, market, template, start FROM round_requests
     WHERE state = 'queued' ORDER BY created_at, id`,
  );
  const update = db.prepare(
    "UPDATE round_requests SET state = ?, reason = ?, round_id = ? WHERE id = ? AND state = 'queued'",
  );
  const selectResult = db.prepare(
    "SELECT state, reason, round_id FROM round_requests WHERE id = ?",
  );

  return {
    add: ({ id, chainId, market, template, start }, now) => {
      insert.run(id, chainId, market, template, start, now);
    },
    queued: () =>
      selectQueued.all().map((row) => ({
        id: String(row.id),
        chainId: Number(row.chain_id),
        market: String(row.market),
        template: String(row.template),
        start: BigInt(Number(row.start)),
      })),
    finish: (id, result) => {
      const isDone = result.state === "done";
      update.run(
        result.state,
        isDone ? null : result.reason,
        isDone ? String(result.roundId) : null,
        id,
      );
    },
    resultOf: (id) => {
      const row = selectResult.get(id);
      if (!row) throw new Error("the request is not in the database any more");
      if (row.state === "queued") return undefined;
      return row.state === "done"
        ? { state: "done", roundId: BigInt(String(row.round_id)) }
        : { state: "failed", reason: String(row.reason) };
    },
  };
}
