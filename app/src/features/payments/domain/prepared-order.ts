import {
	type Authorization,
	type Forecast,
	type Order,
	transferTypes,
	usdcDomain,
} from "./order";

/** An order that waits for the signature of its wallet. It reserves nothing: the copies can sell out before. */
export type PreparedOrder = {
	orderId: string;
	order: Order;
	roundId: bigint;
	/** The forecast the buyer was shown. Undefined for a commit. */
	forecast: Forecast | undefined;
	/** Price of one copy. */
	price: bigint;
	authorization: Omit<Authorization, "signature">;
};

/** Exactly what a wallet signs by EIP-712, ready for JSON. */
export function toTypedData(
	{ order, authorization }: PreparedOrder,
	usdc: `0x${string}`,
) {
	const { from, to, value, validAfter, validBefore, nonce } = authorization;
	return {
		domain: {
			...usdcDomain,
			chainId: order.chainId,
			verifyingContract: usdc,
		},
		types: {
			EIP712Domain: [
				{ name: "name", type: "string" },
				{ name: "version", type: "string" },
				{ name: "chainId", type: "uint256" },
				{ name: "verifyingContract", type: "address" },
			],
			...transferTypes,
		},
		primaryType: "TransferWithAuthorization" as const,
		message: {
			from,
			to,
			value: String(value),
			validAfter: String(validAfter),
			validBefore: String(validBefore),
			nonce,
		},
	};
}

export type TypedData = ReturnType<typeof toTypedData>;
