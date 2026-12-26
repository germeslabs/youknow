import { encodeAbiParameters, type Hex, keccak256, parseAbiParameters } from "viem";

/** The first 8 bytes of `keccak256("YouKnowMarket.commit")`. The market refuses a purchase whose nonce starts with it. */
export const COMMIT_NONCE_TAG: Hex = "0xcd71e99d1542f232";

const hashedFields = parseAbiParameters(
	"uint256 chainId, address market, uint256 roundId, bytes32 commitHash, uint256 price, uint256 collateral",
);

/**
 * The nonce that a seller must sign to pay for an entry, the same as `commitNonceOf` in the contract. It ties the
 * payment to this entry. A seller has to compute it, not take it from a server: an unchecked one protects nothing.
 */
export function commitNonce(order: {
	chainId: number;
	market: Hex;
	roundId: bigint;
	commitHash: Hex;
	/** Price of one copy and the collateral, in USDC base units. */
	price: bigint;
	collateral: bigint;
}): Hex {
	const { chainId, market, roundId, commitHash, price, collateral } = order;
	const hash = keccak256(
		encodeAbiParameters(hashedFields, [BigInt(chainId), market, roundId, commitHash, price, collateral]),
	);
	return `${COMMIT_NONCE_TAG}${hash.slice(2, 50)}`;
}
