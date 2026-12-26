import {
	type Deployment,
	EntryStatus,
	RoundStatus,
	youKnowMarketAbis,
} from "@youknow/shared";
import {
	BaseError,
	ContractFunctionRevertedError,
	ContractFunctionZeroDataError,
	erc20Abi,
	hashTypedData,
	hexToBigInt,
	parseAbi,
	size,
	slice,
	verifyTypedData,
} from "viem";
import { askChain, type ChainClient } from "#/platform/chain/client";
import type { Authorization } from "../domain/order";
import type { MarketReader } from "../ports/market-reader";

const usdcAbi = parseAbi([
	"function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
]);

/** The message x402 clients sign. Name and version belong to USDC on Base Sepolia. */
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

const smartWalletAbi = parseAbi([
	"function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)",
]);
/** What a smart wallet answers to a signature it accepts (ERC-1271). */
const VALID_SIGNATURE = "0x1626ba7e";
const HALF_CURVE_ORDER =
	0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n;

export function createViemMarketReader(client: ChainClient): MarketReader {
	const contract = ({ market, abi }: Deployment) => ({
		address: market,
		abi: youKnowMarketAbis[abi],
	});
	return {
		loadRound: (deployment, roundId) =>
			askChain(async () => {
				const [round, block] = await Promise.all([
					client.readContract({
						...contract(deployment),
						functionName: "getRound",
						args: [roundId],
					}),
					client.getBlock(),
				]);
				if (round.status === RoundStatus.None) return undefined;
				return {
					isOpen: round.status === RoundStatus.Open,
					start: round.start,
					now: block.timestamp,
				};
			}),
		loadEntry: (deployment, entryId) =>
			askChain(async () => {
				const entry = await client.readContract({
					...contract(deployment),
					functionName: "getEntry",
					args: [entryId],
				});
				if (entry.status === EntryStatus.None) return undefined;
				const maxCopies = await client.readContract({
					...contract(deployment),
					functionName: "maxCopies",
					args: [entryId],
				});
				return {
					roundId: entry.roundId,
					seller: entry.seller.toLowerCase() as `0x${string}`,
					commitHash: entry.commitHash,
					price: entry.price,
					hasCopies: entry.sold < maxCopies,
				};
			}),
		loadEntryOf: (deployment, roundId, seller) =>
			askChain(async () => {
				const entryId = await client.readContract({
					...contract(deployment),
					functionName: "entryIdOf",
					args: [roundId, seller],
				});
				if (entryId === 0n) return undefined;
				const { commitHash } = await client.readContract({
					...contract(deployment),
					functionName: "getEntry",
					args: [entryId],
				});
				return { entryId, commitHash };
			}),
		hasBought: (deployment, entryId, buyer) =>
			askChain(async () => {
				const status = await client.readContract({
					...contract(deployment),
					functionName: "purchaseOf",
					args: [entryId, buyer],
				});
				return status !== 0;
			}),
		isSignedBy: async (deployment, authorization) => {
			const { from, signature } = authorization;
			const signed = {
				domain: {
					...usdcDomain,
					chainId: deployment.chainId,
					verifyingContract: deployment.usdc,
				},
				types: transferTypes,
				primaryType: "TransferWithAuthorization" as const,
				message: messageOf(authorization),
			};
			// The same order as in USDC. An ordinary wallet can have code too (EIP-7702), and then only the code decides:
			// USDC refuses even a good signature of its key.
			const code = await askChain(() => client.getCode({ address: from }));
			if (!code)
				return (
					isPlainSignature(signature) &&
					verifyTypedData({ ...signed, address: from, signature }).catch(
						() => false,
					)
				);
			return askChain(async () => {
				try {
					const answer = await client.readContract({
						address: from,
						abi: smartWalletAbi,
						functionName: "isValidSignature",
						args: [hashTypedData(signed), signature],
					});
					return answer === VALID_SIGNATURE;
				} catch (error) {
					if (isRefusal(error)) return false;
					throw error;
				}
			});
		},
		loadWallet: (deployment, { from, nonce }) =>
			askChain(async () => {
				const [balance, isNonceUsed] = await Promise.all([
					client.readContract({
						address: deployment.usdc,
						abi: erc20Abi,
						functionName: "balanceOf",
						args: [from],
					}),
					client.readContract({
						address: deployment.usdc,
						abi: usdcAbi,
						functionName: "authorizationState",
						args: [from, nonce],
					}),
				]);
				return { balance, isNonceUsed };
			}),
	};
}

function messageOf({ signature: _, ...message }: Authorization) {
	return message;
}

/** USDC refuses other forms of a signature, although viem can read them. */
function isPlainSignature(signature: `0x${string}`): boolean {
	return (
		size(signature) === 65 &&
		hexToBigInt(slice(signature, 32, 64)) <= HALF_CURVE_ORDER &&
		["0x1b", "0x1c"].includes(slice(signature, 64).toLowerCase())
	);
}

/** The wallet answered, but not with a yes. A node that does not answer is another case. */
function isRefusal(error: unknown): boolean {
	return (
		error instanceof BaseError &&
		error.walk(
			(cause) =>
				cause instanceof ContractFunctionRevertedError ||
				cause instanceof ContractFunctionZeroDataError,
		) !== null
	);
}
