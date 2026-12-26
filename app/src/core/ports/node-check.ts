/** Something the worker has already read from the contract. Only the given fields are compared. */
export type StoredEvent = {
	chainId: number;
	market: `0x${string}`;
	name: "RoundOpened" | "ForecastCommitted" | "ForecastBought";
	roundId?: bigint;
	entryId?: bigint;
	account?: `0x${string}`;
};

/**
 * Call it before saying that the contract has no such round, entry or purchase. A public node has many servers, and one
 * of them can be behind. Throws `chain.behind` when the worker has already seen the event: the caller must repeat the
 * request, not give up.
 */
export type CheckNodeKnows = (event: StoredEvent) => Promise<void>;
