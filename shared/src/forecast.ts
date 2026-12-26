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

/** The same hash as `commitHashOf` in the contract. The market is not part of it. */
export function hashForecast({ roundId, seller, probs, salt }: Omit<Envelope, "chainId" | "market">): Hex {
	return keccak256(encodeAbiParameters(hashedFields, [roundId, seller, probs, salt]));
}

/**
 * Whether a forecast is the one behind an entry of the same market. The contract accepts a copied hash, so matching by
 * hash alone would open a stranger's forecast before its round starts.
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
