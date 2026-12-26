import { inTransaction, type SqliteDatabase } from "@youknow/shared/db";
import type { Quote } from "../domain/order";
import type { StoredPayment } from "../domain/payment";
import type { PaymentStore } from "../ports/payment-store";

type Hex = `0x${string}`;

// Without the signature: nothing in the site needs it after it is stored.
const columns = `id AS paymentId, kind, state, entry_id AS entryId, tx_hash AS txHash, reason, chain_id AS chainId, market,
	round_id AS roundId, commit_hash AS commitHash, seller, price, collateral, from_address AS "from", nonce`;

export function createSqlitePaymentStore(db: SqliteDatabase): PaymentStore {
	const byId = db.prepare(`SELECT ${columns} FROM payments WHERE id = ?`);
	const byNonce = db.prepare(
		`SELECT ${columns} FROM payments WHERE chain_id = ? AND from_address = ? AND nonce = ?`,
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
	const findByNonce = (chainId: number, from: Hex, nonce: Hex) =>
		row(byNonce.get(chainId, from, nonce));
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
		findByNonce: async (chainId, from, nonce) =>
			findByNonce(chainId, from, nonce),
		findActive: async (quote, from) => findActive(quote, from),
		add: async ({ paymentId, quote, authorization }, createdAt) =>
			inTransaction(db, () => {
				const { order } = quote;
				const { from, nonce } = authorization;
				const existing =
					findByNonce(order.chainId, from, nonce) ?? findActive(quote, from);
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
