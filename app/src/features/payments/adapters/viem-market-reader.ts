import {
	type Deployment,
	EntryStatus,
	RoundStatus,
	youKnowMarketAbis,
} from "@youknow/shared";
import { erc20Abi, parseAbi, verifyTypedData } from "viem";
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
			const signed = {
				address: authorization.from,
				domain: {
					...usdcDomain,
					chainId: deployment.chainId,
					verifyingContract: deployment.usdc,
				},
				types: transferTypes,
				primaryType: "TransferWithAuthorization" as const,
				message: messageOf(authorization),
				signature: authorization.signature,
			};
			// An ordinary wallet needs no request to the node. The function throws for a signature it cannot read.
			if (await verifyTypedData(signed).catch(() => false)) return true;
			return askChain(async () => {
				const code = await client.getCode({ address: authorization.from });
				return code ? client.verifyTypedData(signed) : false;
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
