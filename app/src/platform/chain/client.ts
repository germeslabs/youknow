import {
	BaseError,
	ContractFunctionRevertedError,
	ContractFunctionZeroDataError,
	createPublicClient,
	http,
	InternalRpcError,
} from "viem";
import { baseSepolia } from "viem/chains";
import { type AppError, unavailable } from "#/core/errors/app-error";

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
 * A public node has many servers, and one of them can be behind the others. Use it when an answer contradicts what
 * another server or the worker has already seen.
 */
export function nodeIsBehind(): AppError {
	return unavailable(
		"The blockchain node is behind. Repeat the same request in a few seconds",
		"chain.behind",
	);
}

/**
 * Turns "the node does not answer" into an expected failure that the caller may repeat. It must never look like "no
 * such round". A refusal of the contract, or an address without a contract, is a mistake of ours and stays an error.
 * The full messages of viem have the address of the node, so only the short ones leave this function.
 */
export async function askChain<Result>(
	question: () => Promise<Result>,
): Promise<Result> {
	try {
		return await question();
	} catch (error) {
		if (!(error instanceof BaseError)) throw error;
		// We ask about an entry only after it was seen.
		if (findRevert(error)?.data?.errorName === "UnknownEntry")
			throw nodeIsBehind();
		if (isRefusal(error))
			throw new Error(`Wrong call of the contract: ${error.shortMessage}`);
		console.error("The node does not answer:", error.shortMessage);
		throw unavailable(
			"The blockchain node does not answer. Repeat the same request later.",
			"chain.unavailable",
		);
	}
}

function findRevert(error: BaseError) {
	const revert = error.walk(
		(cause) => cause instanceof ContractFunctionRevertedError,
	);
	return revert as ContractFunctionRevertedError | null;
}

/** Whether the contract refused the call, or there is no contract. False when the node failed. */
export function isRefusal(error: unknown): boolean {
	if (!(error instanceof BaseError)) return false;
	if (error.walk((cause) => cause instanceof ContractFunctionZeroDataError))
		return true;
	// viem also calls an internal error of the node a revert. Some nodes report real reverts with the same code.
	const internal = error.walk(
		(cause) => (cause as { code?: unknown }).code === InternalRpcError.code,
	);
	const isNodeFailure =
		internal !== null && !/execution reverted/i.test(internal.message);
	return findRevert(error) !== null && !isNodeFailure;
}
