import { inTransaction, type SqliteDatabase } from "@youknow/shared/db";
import type { EnvelopeStore } from "../ports/envelope-store";

export function createSqliteEnvelopeStore(db: SqliteDatabase): EnvelopeStore {
	const find = db.prepare(
		"SELECT 1 FROM envelopes WHERE chain_id = ? AND market = ? AND commit_hash = ?",
	);
	const findForEntry = db.prepare(
		`SELECT probs, salt FROM envelopes WHERE chain_id = ? AND market = ? AND commit_hash = ? AND round_id = ?
		AND seller = coalesce(?, seller)`,
	);
	const count = db.prepare(
		"SELECT count(*) AS total FROM envelopes WHERE chain_id = ? AND market = ? AND round_id = ?",
	);
	const insert = db.prepare(
		`INSERT INTO envelopes (chain_id, market, commit_hash, round_id, seller, probs, salt, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
	);
	return {
		has: async ({ chainId, market, commitHash }) =>
			find.get(chainId, market, commitHash) !== undefined,
		hasForEntry: async ({ chainId, market, commitHash, roundId, seller }) =>
			findForEntry.get(
				chainId,
				market,
				commitHash,
				String(roundId),
				seller ?? null,
			) !== undefined,
		loadForEntry: async (entry) => {
			const { chainId, market, commitHash, roundId, seller } = entry;
			const row = findForEntry.get(
				chainId,
				market,
				commitHash,
				String(roundId),
				seller,
			);
			if (!row) return undefined;
			const probs = JSON.parse(String(row.probs)) as number[];
			const salt = String(row.salt) as `0x${string}`;
			return { chainId, market, roundId, seller, probs, salt };
		},
		save: async (envelope, { createdAt, limit }) => {
			const { chainId, market, commitHash, seller, probs, salt } = envelope;
			const roundId = String(envelope.roundId);
			return inTransaction(db, () => {
				if (find.get(chainId, market, commitHash)) return true;
				if (Number(count.get(chainId, market, roundId)?.total) >= limit)
					return false;
				insert.run(
					chainId,
					market,
					commitHash,
					roundId,
					seller,
					JSON.stringify(probs),
					salt,
					createdAt.getTime(),
				);
				return true;
			});
		},
	};
}
