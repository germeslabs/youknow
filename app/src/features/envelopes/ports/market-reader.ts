import type { Deployment } from "@youknow/shared";
import type {
	OpenRequest,
	PurchaseFacts,
	RoundFacts,
} from "../domain/envelope";

export type MarketReader = {
	/** Undefined when the contract has no such round. Throws when the node does not answer. */
	loadRound: (
		deployment: Deployment,
		roundId: bigint,
	) => Promise<RoundFacts | undefined>;
	/** The hash the seller committed in this round, or undefined without an entry. */
	loadCommitHash: (
		deployment: Deployment,
		roundId: bigint,
		seller: `0x${string}`,
	) => Promise<`0x${string}` | undefined>;
	/** Undefined when the contract has no such entry. */
	loadPurchase: (
		deployment: Deployment,
		entryId: bigint,
		buyer: `0x${string}`,
	) => Promise<PurchaseFacts | undefined>;
	/** Whether the buyer signed exactly this request. Smart wallets are asked through the node. */
	isSignedByBuyer: (request: OpenRequest) => Promise<boolean>;
};
