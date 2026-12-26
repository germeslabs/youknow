import type { Deployment } from "@youknow/shared";
import { notFound } from "#/core/errors/app-error";
import type { CheckNodeKnows } from "#/core/ports/node-check";
import type { RoundFacts } from "../domain/envelope";
import type { MarketReader } from "../ports/market-reader";

type Deps = {
	findMarket: (chainId: number, market: string) => Deployment | undefined;
	reader: Pick<MarketReader, "loadRound" | "loadCommitHash">;
	checkNodeKnows: CheckNodeKnows;
};

/** What a seller has to know before making a forecast. Read from the contract, so a new round is there at once. */
export async function describeRound(
	{ findMarket, reader, checkNodeKnows }: Deps,
	request: {
		chainId: number;
		market: string;
		roundId: bigint;
		seller: `0x${string}`;
	},
): Promise<RoundFacts & { hasEntry: boolean }> {
	const { chainId, market, roundId, seller } = request;
	const deployment = findMarket(chainId, market);
	if (!deployment)
		throw notFound("We do not serve this market", "envelopes.unknown_market");
	const [round, commitHash] = await Promise.all([
		reader.loadRound(deployment, roundId),
		reader.loadCommitHash(deployment, roundId, seller),
	]);
	const place = { chainId, market: deployment.market, roundId };
	if (!round) {
		await checkNodeKnows({ ...place, name: "RoundOpened" });
		throw notFound(
			"The market has no such round. If it was opened a moment ago, try again",
			"envelopes.unknown_round",
		);
	}
	if (!commitHash)
		await checkNodeKnows({
			...place,
			name: "ForecastCommitted",
			account: seller,
		});
	return { ...round, hasEntry: commitHash !== undefined };
}
