import { type Deployments, findDeployment } from "@youknow/shared";
import type { IClock } from "#/core/ports/clock";
import { createSqliteEnvelopeStore } from "#/features/envelopes/adapters/sqlite-envelope-store";
import { createViemMarketReader } from "#/features/envelopes/adapters/viem-market-reader";
import {
	type SubmitEnvelopeInput,
	submitEnvelope,
} from "#/features/envelopes/usecases/submit-envelope";
import type { ChainClient } from "#/platform/chain/client";
import { createNodeCheck } from "#/platform/chain/node-check";
import { createRateLimit } from "#/platform/http/rate-limit";
import type { SqliteDatabase } from "#/platform/sqlite/client";

export type ApplicationDeps = {
	db: SqliteDatabase;
	chain: ChainClient;
	deployments: Deployments;
	generateSalt: () => `0x${string}`;
	clock: IClock;
};

/** Everything the pages, the API and MCP may do. They call these functions directly, never over HTTP. */
export function createApplication(deps: ApplicationDeps) {
	const { db, chain, deployments, generateSalt, clock } = deps;
	const envelopes = {
		findMarket: (chainId: number, market: string) =>
			findDeployment(deployments, chainId, market),
		reader: createViemMarketReader(chain),
		checkNodeKnows: createNodeCheck(db),
		store: createSqliteEnvelopeStore(db),
		generateSalt,
		clock,
	};
	return {
		/** Call it first in every route and MCP tool, except the health check. */
		checkRate: createRateLimit(clock),
		submitEnvelope: (input: SubmitEnvelopeInput) =>
			submitEnvelope(envelopes, input),
	};
}

export type Application = ReturnType<typeof createApplication>;
