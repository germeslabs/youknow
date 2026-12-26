import { inTransaction, type SqliteDatabase } from "@youknow/shared/db";
import type { Authorization, Quote } from "../domain/order";
import type { StoredPayment } from "../domain/payment";
import type { PaymentStore } from "../ports/payment-store";

type Hex = `0x${string}`;

// Without the signature: nothing in the site needs it after it is stored.
const columns = `id AS paymentId, kind, state, entry_id AS entryId, tx_hash AS txHash, reason, chain_id AS chainId, market,
	round_id AS roundId, commit_hash AS commitHash, seller, price, collateral, from_address AS "from", nonce`;

export function createSqlitePaymentStore(db: SqliteDatabase): PaymentStore {
	const byId = db.prepare(`SELECT ${columns} FROM payments WHERE id = ?`);
	const isExact =
		"(valid_after = ?4 AND valid_before = ?5 AND coalesce(collateral, price) = ?6)";
	const repeat = db.prepare(
		`SELECT ${columns} FROM payments WHERE chain_id = ?1 AND from_address = ?2 AND nonce = ?3
		AND (state <> 'failed' OR ${isExact})
		ORDER BY kind = 'buy' AND ${isExact} DESC, state = 'failed', rowid DESC LIMIT 1`,
	);
	const activeCommit = db.prepare(
		`SELECT ${columns} FROM payments WHERE chain_id = ? AND market = ? AND from_address = ? AND kind = 'commit'
		AND round_id = ? AND state <> 'failed'`,
	);
	const activeBuy = db.prepare(
		`SELECT ${columns} FROM payments WHERE chain_id = ? AND market = ? AND from_address = ? AND kind = 'buy'
		AND entry_id = ? AND state <> 'failed'`,
	);
	const insert = db.prepare(
		`INSERT INTO payments (id, chain_id, market, kind, round_id, entry_id, commit_hash, seller, price, collateral,
		from_address, valid_after, valid_before, nonce, signature, state, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
	);

	const row = (value: unknown) => value as StoredPayment | undefined;
	const findRepeat = (
		chainId: number,
		{ from, nonce, validAfter, validBefore, value }: Authorization,
	) =>
		row(
			repeat.get(chainId, from, nonce, validAfter, validBefore, String(value)),
		);
	const findActive = ({ order, roundId }: Quote, from: Hex) =>
		row(
			order.kind === "buy"
				? activeBuy.get(
						order.chainId,
						order.market,
						from,
						String(order.entryId),
					)
				: activeCommit.get(order.chainId, order.market, from, String(roundId)),
		);

	return {
		get: async (paymentId) => row(byId.get(paymentId)),
		findRepeat: async (chainId, authorization) =>
			findRepeat(chainId, authorization),
		findActive: async (quote, from) => findActive(quote, from),
		add: async ({ paymentId, quote, authorization }, createdAt) =>
			inTransaction(db, () => {
				const { order } = quote;
				const { from, nonce } = authorization;
				const existing =
					findRepeat(order.chainId, authorization) ?? findActive(quote, from);
				if (existing) return { added: false, payment: existing };
				const isCommit = order.kind === "commit";
				insert.run(
					paymentId,
					order.chainId,
					order.market,
					order.kind,
					String(quote.roundId),
					isCommit ? null : String(order.entryId),
					isCommit ? order.commitHash : (quote.forecast?.commitHash ?? null),
					quote.forecast?.seller ?? null,
					String(quote.price),
					isCommit ? String(order.collateral) : null,
					from,
					authorization.validAfter,
					authorization.validBefore,
					nonce,
					authorization.signature,
					createdAt.getTime(),
				);
				return { added: true, payment: byId.get(paymentId) as StoredPayment };
			}),
	};
}
