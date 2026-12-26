import type { ClaimRecord } from "../domain/claim";
import type { Page } from "./round-store";

type Hex = `0x${string}`;

/** Entries and purchases of one account, from the stored events. */
export type ClaimStore = {
	/** Newest first, from all markets in the database. */
	listClaims: (account: Hex, page: Page) => Promise<ClaimRecord[]>;
};

/** What the contract would pay now and whether it has already paid, in the order of the claims. Throws when the node does not answer or knows less than the events. */
export type LoadClaimable = (
	claims: readonly Pick<
		ClaimRecord,
		"kind" | "chainId" | "market" | "roundId" | "entryId"
	>[],
	account: Hex,
) => Promise<{ ready: boolean; amount: bigint; isPaid: boolean }[]>;
