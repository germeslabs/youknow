import type { SqliteDatabase } from "@youknow/shared/db";
import type { PreparedOrder } from "../domain/prepared-order";
import type { OrderStore } from "../ports/order-store";

type Hex = `0x${string}`;
type Row = {
	id: string;
	chain_id: number;
	market: Hex;
	kind: "commit" | "buy";
	round_id: string;
	entry_id: string;
	wallet: Hex;
	amount: string;
	price: string;
	commit_hash: Hex;
	seller: Hex | null;
	valid_after: number;
	valid_before: number;
	nonce: Hex;
};

export function createSqliteOrderStore(db: SqliteDatabase): OrderStore {
	const select = db.prepare("SELECT * FROM orders WHERE id = ?");
	const insert = db.prepare(
		`INSERT INTO orders (id, chain_id, market, kind, round_id, entry_id, wallet, amount, price, commit_hash, seller,
		valid_after, valid_before, nonce, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	);
	return {
		add: async (prepared, createdAt) => {
			const { orderId, order, roundId, forecast, price, authorization } =
				prepared;
			insert.run(
				orderId,
				order.chainId,
				order.market,
				order.kind,
				String(roundId),
				order.kind === "buy" ? String(order.entryId) : null,
				authorization.from,
				String(authorization.value),
				String(price),
				order.kind === "commit"
					? order.commitHash
					: (forecast?.commitHash ?? null),
				forecast?.seller ?? null,
				authorization.validAfter,
				authorization.validBefore,
				authorization.nonce,
				createdAt.getTime(),
			);
		},
		get: async (orderId) => {
			const row = select.get(orderId) as Row | undefined;
			return row && toPreparedOrder(row);
		},
	};
}

function toPreparedOrder(row: Row): PreparedOrder {
	const market = { chainId: row.chain_id, market: row.market };
	const roundId = BigInt(row.round_id);
	const price = BigInt(row.price);
	const value = BigInt(row.amount);
	return {
		orderId: row.id,
		order:
			row.kind === "buy"
				? { kind: "buy", ...market, entryId: BigInt(row.entry_id) }
				: {
						kind: "commit",
						...market,
						roundId,
						commitHash: row.commit_hash,
						price,
						collateral: value,
					},
		roundId,
		forecast:
			row.seller === null
				? undefined
				: { roundId, seller: row.seller, commitHash: row.commit_hash },
		price,
		authorization: {
			from: row.wallet,
			to: row.market,
			value,
			validAfter: BigInt(row.valid_after),
			validBefore: BigInt(row.valid_before),
			nonce: row.nonce,
		},
	};
}
