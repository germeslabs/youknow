import { encodeAbiParameters, type Hex, keccak256, parseAbiParameters } from "viem";

/** A forecast with everything its hash needs, and the market it is for. Secret until it is revealed. */
export type Envelope = {
	chainId: number;
	market: Hex;
	roundId: bigint;
	seller: Hex;
	/** Basis points in the order of the round's assets: 6200 is 62% for "ends higher". */
	probs: readonly number[];
	/** 32 new random bytes for every entry. */
	salt: Hex;
};

const hashedFields = parseAbiParameters("uint256 roundId, address seller, uint16[] probs, bytes32 salt");

/** Between 45% and 55% a seller takes no side: such a forecast earns almost nothing on average. */
export function isUnsure(probability: number): boolean {
	return probability >= 4500 && probability <= 5500;
}

/**
 * The same hash as `commitHashOf` in the contract. The market is not part of it. A wrong value is refused here, because
 * the library would put it into its message or, for some salts, hash something else.
 */
export function hashForecast({ roundId, seller, probs, salt }: Omit<Envelope, "chainId" | "market">): Hex {
	if (!/^0x[0-9a-fA-F]{64}$/.test(salt)) throw new Error("The salt must be 32 bytes in hexadecimal");
	if (!probs.every((value) => Number.isInteger(value) && value >= 0 && value <= 65_535)) {
		throw new Error("Every probability must be a whole number from 0 to 65535");
	}
	return keccak256(encodeAbiParameters(hashedFields, [roundId, seller, probs, salt]));
}

/**
 * Whether a forecast is the one behind an entry. The caller makes sure that both are of the same chain and market. The
 * contract accepts a copied hash, so matching by hash alone would open a stranger's forecast before its round starts.
 */
export function belongsToEntry(
	envelope: Omit<Envelope, "chainId" | "market">,
	entry: { roundId: bigint; seller: Hex; commitHash: Hex },
): boolean {
	return (
		envelope.roundId === entry.roundId &&
		envelope.seller.toLowerCase() === entry.seller.toLowerCase() &&
		hashForecast(envelope) === entry.commitHash.toLowerCase()
	);
}
