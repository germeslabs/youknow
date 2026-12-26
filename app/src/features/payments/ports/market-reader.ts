import type { Deployment } from "@youknow/shared";
import type { Authorization, Quote } from "../domain/order";

type Hex = `0x${string}`;

export type RoundFacts = {
	isOpen: boolean;
	start: bigint;
	/** Time of the latest block, in seconds since 1970. */
	now: bigint;
};

export type EntryFacts = {
	roundId: bigint;
	seller: Hex;
	commitHash: Hex;
	price: bigint;
	hasCopies: boolean;
};

export type CommittedEntry = {
	entryId: bigint;
	commitHash: Hex;
	price: bigint;
	collateral: bigint;
};

/** Every function throws when the node does not answer. Undefined means that the contract has no such thing. */
export type MarketReader = {
	loadRound: (
		deployment: Deployment,
		roundId: bigint,
	) => Promise<RoundFacts | undefined>;
	loadEntry: (
		deployment: Deployment,
		entryId: bigint,
	) => Promise<EntryFacts | undefined>;
	loadEntryOf: (
		deployment: Deployment,
		roundId: bigint,
		seller: Hex,
	) => Promise<CommittedEntry | undefined>;
	hasBought: (
		deployment: Deployment,
		entryId: bigint,
		buyer: Hex,
	) => Promise<boolean>;
	/** Also accepts smart wallets, as USDC does. */
	isSignedBy: (
		deployment: Deployment,
		authorization: Authorization,
	) => Promise<boolean>;
	loadWallet: (
		deployment: Deployment,
		authorization: Authorization,
	) => Promise<{ balance: bigint; isNonceUsed: boolean }>;
};

export type FindEnvelope = (
	quote: Pick<Quote, "roundId"> & {
		chainId: number;
		market: Hex;
		commitHash: Hex;
		/** Not known before the payment is signed. */
		seller?: Hex;
	},
) => Promise<boolean>;
