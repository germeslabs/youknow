import type { Deployment } from "@youknow/shared";
import type { Claim } from "../domain/claim";
import type { Position } from "../domain/round";
import type { ClaimStore, LoadClaimable } from "../ports/claim-store";
import type { RoundStore } from "../ports/round-store";
import { completeUpTo, isServed, PAGE_SIZE } from "./read-rounds";

export type ListClaimsDeps = {
	markets: readonly Pick<Deployment, "chainId" | "market">[];
	store: Pick<RoundStore, "getCaughtUpTo">;
	claims: ClaimStore;
	loadClaimable: LoadClaimable;
};

/**
 * Everything an account has been paid or can still get. Which entries and copies it has comes from the events, how much
 * it can get now from the contract.
 */
export async function listClaims(
	{ markets, store, claims, loadClaimable }: ListClaimsDeps,
	account: `0x${string}`,
	cursor?: Position,
): Promise<{
	items: Claim[];
	nextCursor: Position | null;
	asOf: number | null;
}> {
	if (markets.length === 0) return { items: [], nextCursor: null, asOf: null };
	const asOf = await completeUpTo(store, markets);
	const records = await claims.listClaims(account, {
		after: cursor,
		limit: PAGE_SIZE + 1,
	});
	const page = records.slice(0, PAGE_SIZE);
	const served = page.filter((record) => isServed(markets, record));
	const unpaid = served.filter(({ claimed }) => !claimed);
	const claimable =
		unpaid.length === 0 ? [] : await loadClaimable(unpaid, account);
	const items = served.map(({ position: _, claimed, ...claim }): Claim => {
		if (claimed) return { ...claim, ready: false, claimed: true, ...claimed };
		const index = unpaid.findIndex(
			({ kind, market, entryId, chainId }) =>
				kind === claim.kind &&
				market === claim.market &&
				entryId === claim.entryId &&
				chainId === claim.chainId,
		);
		const now = claimable[index];
		if (!now) throw new Error(`No answer about entry ${claim.entryId}`);
		return {
			...claim,
			ready: now.ready,
			amount: now.ready ? String(now.amount) : null,
			claimed: now.isPaid,
			txHash: null,
		};
	});
	const nextCursor =
		records.length > PAGE_SIZE ? (page.at(-1)?.position ?? null) : null;
	return { items, nextCursor, asOf };
}
