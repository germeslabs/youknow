import { parseAbi } from "viem";
import { type ChainClient, isRefusal } from "./client";

type Hex = `0x${string}`;

const smartWalletAbi = parseAbi([
	"function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)",
]);
/** What a smart wallet answers to a signature it accepts (ERC-1271). */
const VALID_SIGNATURE = "0x1626ba7e";

/**
 * Asks the code of a wallet about a signature. Call it inside `askChain`: a failure of the node must not look like a
 * wrong signature, as it does in `verifyMessage` of viem.
 */
export async function isAcceptedByWallet(
	client: Pick<ChainClient, "readContract">,
	wallet: Hex,
	hash: Hex,
	signature: Hex,
): Promise<boolean> {
	try {
		const answer = await client.readContract({
			address: wallet,
			abi: smartWalletAbi,
			functionName: "isValidSignature",
			args: [hash, signature],
		});
		return answer === VALID_SIGNATURE;
	} catch (error) {
		if (isRefusal(error)) return false;
		throw error;
	}
}
