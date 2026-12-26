import type { SqliteDatabase } from "@youknow/shared/db";
import type { CheckNodeKnows } from "#/core/ports/node-check";
import { nodeIsBehind } from "./client";

export function createNodeCheck(db: SqliteDatabase): CheckNodeKnows {
	const find = db.prepare(
		`SELECT 1 FROM events WHERE chain_id = ? AND market = ? AND name = ? AND round_id IS coalesce(?, round_id)
		AND entry_id IS coalesce(?, entry_id) AND account IS coalesce(?, account) LIMIT 1`,
	);
	const text = (id?: bigint) => (id === undefined ? null : String(id));
	return async ({ chainId, market, name, roundId, entryId, account }) => {
		const isStored = find.get(
			chainId,
			market,
			name,
			text(roundId),
			text(entryId),
			account ?? null,
		);
		if (isStored) throw nodeIsBehind();
	};
}
