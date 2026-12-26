import {
	COMMIT_NONCE_TAG,
	commitNonce,
	MIN_SALE_PRICE,
	PRICE_STEP,
} from "@youknow/shared";

type Hex = `0x${string}`;

/** What a participant pays for. */
export type Order = CommitOrder | BuyOrder;

export type CommitOrder = {
	kind: "commit";
	chainId: number;
	market: Hex;
	roundId: bigint;
	commitHash: Hex;
	/** USDC base units. */
	price: bigint;
	collateral: bigint;
};

export type BuyOrder = {
	kind: "buy";
	chainId: number;
	market: Hex;
	entryId: bigint;
};

/** The fields of USDC's `TransferWithAuthorization`, signed by the participant. The signature is a secret. */
export type Authorization = {
	from: Hex;
	to: Hex;
	value: bigint;
	/** Seconds since 1970. */
	validAfter: bigint;
	validBefore: bigint;
	nonce: Hex;
	signature: Hex;
};

/** Name and version in the EIP-712 domain of USDC on Base Sepolia. Wallets sign them. */
export const usdcDomain = { name: "USDC", version: "2" } as const;

export const transferTypes = {
	TransferWithAuthorization: [
		{ name: "from", type: "address" },
		{ name: "to", type: "address" },
		{ name: "value", type: "uint256" },
		{ name: "validAfter", type: "uint256" },
		{ name: "validBefore", type: "uint256" },
		{ name: "nonce", type: "bytes32" },
	],
} as const;

/**
 * The rule of the contract. A seller signs one certain nonce, so the payment is good for this entry only. A buyer
 * chooses the nonce, but not one that looks like a seller's.
 */
export function hasValidNonce(
	order: Order,
	{ nonce }: Pick<Authorization, "nonce">,
): boolean {
	return order.kind === "commit"
		? nonce === commitNonce(order)
		: !nonce.startsWith(COMMIT_NONCE_TAG);
}

/**
 * An id of an entry is not enough: after a chain reorganization the same id can belong to another forecast. The
 * contract accepts a copied hash, so the seller belongs to it too.
 */
export type Forecast = { roundId: bigint; seller: Hex; commitHash: Hex };

export function isSameForecast(
	one: Forecast | undefined,
	other: Forecast | undefined,
): boolean {
	return (
		one?.roundId === other?.roundId &&
		one?.seller === other?.seller &&
		one?.commitHash === other?.commitHash
	);
}

/** An order together with what the contract says about it. */
export type Quote = {
	order: Order;
	roundId: bigint;
	/** Whose forecast a buyer pays for. Undefined for a commit. */
	forecast: Forecast | undefined;
	/** Price of one copy. */
	price: bigint;
	/** What the participant pays: the collateral for an entry, the price for a copy. */
	amount: bigint;
	payTo: Hex;
	usdc: Hex;
	/** The latest moment a signature may be valid until, in seconds since 1970. */
	validUntil: bigint;
	/** Time of the latest block, in seconds since 1970. */
	now: bigint;
};

/** The worker needs time to send a payment. The contract refuses everything from the first second of the round. */
export const SECONDS_BEFORE_START = { commit: 60n, buy: 30n } as const;

/** Whether a payment sent now would no longer arrive before the round starts. */
export function isTooLate(
	kind: Order["kind"],
	now: bigint,
	start: bigint,
): boolean {
	return now + SECONDS_BEFORE_START[kind] > start;
}

/** The latest moment to hand in a signed payment. Its signature is valid for a little longer. */
export function acceptedUntil(
	kind: Order["kind"],
	start: bigint,
	validBefore: bigint,
): bigint {
	const lastArrival = start - SECONDS_BEFORE_START[kind];
	return lastArrival < validBefore ? lastArrival : validBefore;
}

/** A signature lives this long at most, */
export const MAX_SIGNATURE_SECONDS = 300n;
/** and ends this long before the round starts: the contract refuses one that ends later than the start. */
const MARGIN_SECONDS = 5n;

export function latestValidBefore(now: bigint, start: bigint): bigint {
	const byAge = now + MAX_SIGNATURE_SECONDS;
	const byStart = start - MARGIN_SECONDS;
	return byAge < byStart ? byAge : byStart;
}

const MAX_UINT128 = 2n ** 128n - 1n;

/** The rules of the contract, so that nobody signs an order that it would refuse, and our own lowest price. */
export function hasValidPrice({ price }: CommitOrder): boolean {
	return (
		price >= MIN_SALE_PRICE && price % PRICE_STEP === 0n && price <= MAX_UINT128
	);
}

/** The collateral is 1.6 of the price for every copy and must cover at least one. */
export function hasValidCollateral({ price, collateral }: CommitOrder) {
	return collateral * 10n >= price * 16n && collateral <= MAX_UINT128;
}
