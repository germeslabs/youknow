import type { SqliteDatabase } from "@youknow/shared/db";
import type { ClaimRecord } from "../domain/claim";
import type { ClaimStore } from "../ports/claim-store";

type Row = Omit<ClaimRecord, "position" | "claimed"> & {
	block: number;
	logIndex: number;
	paid: string | null;
	txHash: `0x${string}` | null;
};

const paidEvent = `events paid WHERE paid.chain_id = event.chain_id AND paid.market = event.market
	AND paid.entry_id = event.entry_id AND paid.account = event.account
	AND paid.name = CASE event.name WHEN 'ForecastBought' THEN 'RefundClaimed' ELSE 'PayoutClaimed' END`;

export function createSqliteClaimStore(db: SqliteDatabase): ClaimStore {
	const list = db.prepare(
		`SELECT CASE event.name WHEN 'ForecastBought' THEN 'refund' ELSE 'payout' END AS kind,
		event.chain_id AS chainId, event.market, event.round_id AS roundId, event.entry_id AS entryId,
		event.block_number AS block, event.log_index AS logIndex,
		(SELECT data FROM ${paidEvent}) AS paid, (SELECT tx_hash FROM ${paidEvent}) AS txHash
		FROM events event WHERE event.account = ? AND event.name IN ('ForecastBought', 'ForecastCommitted')
		AND (event.block_number, event.log_index) < (?, ?)
		ORDER BY event.block_number DESC, event.log_index DESC LIMIT ?`,
	);
	return {
		listClaims: async (account, { after, limit }) => {
			const rows = list.all(
				account,
				after?.block ?? Number.MAX_SAFE_INTEGER,
				after?.logIndex ?? 0,
				limit,
			) as unknown as Row[];
			return rows.map(({ block, logIndex, paid, txHash, ...claim }) => ({
				...claim,
				position: { block, logIndex },
				claimed:
					paid === null || txHash === null
						? null
						: { amount: JSON.parse(paid).amount, txHash },
			}));
		},
	};
}
