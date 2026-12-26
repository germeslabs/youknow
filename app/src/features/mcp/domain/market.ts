import type { AccountData } from "./account";
import type { ClaimCall, ClaimData } from "./claim";
import type {
	Page,
	Position,
	RoundData,
	RoundEntries,
	RoundPhase,
} from "./round";

type Hex = `0x${string}`;

/** An entry or a round with its market: every deployment counts from 1, so an id alone says nothing. */
export type Reference = { chainId: number; market: Hex; id: bigint };

/** What a wallet signs by EIP-712. */
export type TypedData = {
	domain: {
		name: string;
		version: string;
		chainId: number;
		verifyingContract: string;
	};
	types: Record<string, readonly { name: string; type: string }[]>;
	primaryType: string;
	message: Record<string, string>;
};

export type OrderToSign = {
	orderId: string;
	/** Price of one copy in USDC base units. */
	price: bigint;
	/** The last second when the server takes the signature, since 1970. The signature itself is valid for longer. */
	expiresAt: bigint;
	typedData: TypedData;
};

export type PaymentResult = {
	kind: "commit" | "buy";
	state: "queued" | "sent" | "done" | "failed";
	/** Null while a new entry has no id yet. */
	entry: Reference | null;
	/** When a bought forecast opens. Null for a sale, until the purchase is done, and if the entry is gone. */
	opensAt: bigint | null;
	/** Until then others could still use the signature, also after the payment has failed. */
	signatureEndsAt: bigint;
	txHash: string | null;
	reason: string | null;
};

export type Purchase = {
	hasBought: boolean;
	roundId: bigint;
	seller: Hex;
	/** From the contract, not from our database. */
	commitHash: Hex;
	/** Feed ids in the order of the probabilities. */
	assets: readonly Hex[];
	start: bigint;
	/** Time of the latest block. */
	now: bigint;
};

export type RoundForSeller = {
	/** Feed ids in the order of the probabilities. */
	assets: readonly Hex[];
	start: bigint;
	/** Time of the latest block. */
	now: bigint;
	hasEntry: boolean;
};

export type OpenedForecast = { probs: readonly number[]; salt: Hex };

/** Everything the tools need from the rest of the application. */
export type McpMarket = {
	checkRate: (headers: Headers, kind: "read" | "write") => void;
	listRounds: (filter: {
		phases: readonly RoundPhase[];
		symbol: string | undefined;
		cursor: Position | undefined;
	}) => Promise<Page & { items: RoundData[] }>;
	readRound: (
		round: Reference,
		cursor: Position | undefined,
	) => Promise<Page & RoundData & RoundEntries>;
	/** Everything that an address sold and bought. The cursor is about the deals. */
	readAccount: (
		account: Hex,
		cursor: Position | undefined,
	) => Promise<Page & AccountData>;
	/** `call` is there for money that is ready and not paid yet. */
	listClaims: (
		account: Hex,
		cursor: Position | undefined,
	) => Promise<Page & { items: (ClaimData & { call?: ClaimCall })[] }>;
	describePurchase: (entry: Reference, buyer: Hex) => Promise<Purchase>;
	describeRound: (round: Reference, seller: Hex) => Promise<RoundForSeller>;
	prepareBuy: (entry: Reference, buyer: Hex) => Promise<OrderToSign>;
	/** Keeps the forecast with a new salt, then prepares the order for its hash. */
	prepareCommit: (forecast: {
		network: string;
		round: Reference;
		seller: Hex;
		probs: readonly number[];
		price: bigint;
		collateral: bigint;
	}) => Promise<OrderToSign & { salt: Hex; commitHash: Hex }>;
	/** Refuses an order of the other kind. Waits up to 20 seconds. A repeat is safe and returns the same payment. */
	submitOrder: (
		kind: "commit" | "buy",
		orderId: string,
		signature: Hex,
	) => Promise<PaymentResult>;
	openForecast: (request: {
		entry: Reference;
		buyer: Hex;
		expiresAt: number;
		signature: Hex;
	}) => Promise<OpenedForecast>;
};

export function formatReference({ chainId, market, id }: Reference): string {
	return `${chainId}/${market}/${id}`;
}
