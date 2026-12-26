import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
	acceptedUntil,
	hasValidNonce,
	latestValidBefore,
	type Order,
} from "./order";
import { toTypedData } from "./prepared-order";

type Hex = `0x${string}`;
type Message = {
	from: Hex;
	to: Hex;
	value: string;
	validAfter: string;
	validBefore: string;
	nonce: Hex;
};
type Vectors = {
	base: {
		quote: {
			expiresAt: string;
			typedData: { domain: { verifyingContract: Hex }; message: Message };
		};
		chain: { head: { time: string }; round: { start: string } };
	};
	accepted: {
		name: string;
		set: Record<string, string>;
		submitBefore: string;
		validBefore: string;
	}[];
	refused: { name: string; set: Record<string, unknown> }[];
};

/**
 * The local wallet refuses an order that differs from these examples. When this test fails, wallets that are already
 * installed would refuse the orders of the market too: change both sides together.
 */
const { base, accepted, refused } = JSON.parse(
	readFileSync(
		join(
			import.meta.dirname,
			"../../../../../wallet/tests/vectors/orders.json",
		),
		"utf8",
	),
) as Vectors;
const { typedData, expiresAt } = base.quote;
const { message } = typedData;
const start = BigInt(base.chain.round.start);
const order: Order = {
	kind: "buy",
	chainId: 84_532,
	market: message.to,
	entryId: 7n,
};

it("prepares exactly the order that the wallet accepts", () => {
	const validBefore = latestValidBefore(BigInt(base.chain.head.time), start);
	const prepared = {
		orderId: "order-1",
		order,
		roundId: 3n,
		forecast: undefined,
		price: BigInt(message.value),
		authorization: {
			from: message.from,
			to: message.to,
			value: BigInt(message.value),
			validAfter: 0n,
			validBefore,
			nonce: message.nonce,
		},
	};
	const actual = toTypedData(prepared, typedData.domain.verifyingContract);
	// As JSON, the form in which the wallet gets it.
	expect(JSON.parse(JSON.stringify(actual))).toEqual(typedData);
	expect(acceptedUntil("buy", start, validBefore)).toBe(BigInt(expiresAt));
});

it.each(accepted)("has the same deadlines: $name", (vector) => {
	const startsAt = BigInt(vector.set["chain.round.start"] ?? start);
	expect(acceptedUntil("buy", startsAt, BigInt(vector.validBefore))).toBe(
		BigInt(vector.submitBefore),
	);
});

it("never uses the nonces of a seller that the wallet refuses", () => {
	const path = "quote.typedData.message.nonce";
	const sellerNonces = refused
		.filter(({ name }) => name.startsWith("a nonce of a seller"))
		.map(({ set }) => String(set[path]).toLowerCase() as Hex);
	expect(sellerNonces).not.toHaveLength(0);
	for (const nonce of sellerNonces)
		expect(hasValidNonce(order, { nonce })).toBe(false);
});
