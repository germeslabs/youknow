import {
	BaseError,
	ContractFunctionRevertedError,
	ContractFunctionZeroDataError,
	createPublicClient,
	http,
} from "viem";
import { baseSepolia } from "viem/chains";
import { unavailable } from "#/core/errors/app-error";

const REQUEST_TIMEOUT_MS = 5_000;

export function createChainClient(url: string) {
	return createPublicClient({
		chain: baseSepolia,
		// Without this viem would answer some reads from its own memory.
		cacheTime: 0,
		transport: http(url, { timeout: REQUEST_TIMEOUT_MS, retryCount: 1 }),
	});
}

export type ChainClient = ReturnType<typeof createChainClient>;

/**
 * Turns "the node does not answer" into an expected failure that the caller may repeat. It must never look like "no
 * such round". A refusal of the contract, or an address without a contract, is a mistake of ours and stays an error.
 */
export async function askChain<Result>(
	question: () => Promise<Result>,
): Promise<Result> {
	try {
		return await question();
	} catch (error) {
		if (!(error instanceof BaseError)) throw error;
		const isOurMistake = error.walk(
			(cause) =>
				cause instanceof ContractFunctionRevertedError ||
				cause instanceof ContractFunctionZeroDataError,
		);
		if (isOurMistake) throw error;
		// The full message has the address of the node.
		console.error("The node does not answer:", error.shortMessage);
		throw unavailable(
			"The blockchain node does not answer. Repeat the same request later.",
			"chain.unavailable",
		);
	}
}
