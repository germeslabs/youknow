import type { Deployment } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import { createHermes } from "#/features/prices/adapters/hermes";
import { createSqlitePriceStore } from "#/features/prices/adapters/sqlite-price-store";
import { createEvidenceFinder } from "#/features/prices/usecases/create-evidence-finder";
import { createPriceCollector } from "#/features/prices/usecases/create-price-collector";
import type { FindEvidenceFn } from "#/features/rounds/ports/price-evidence";
import type { LoadPricesFn } from "#/features/rounds/ports/prices";
import type { ChainClient } from "#/platform/chain/client";
import { createRoundReader, feedsOf, type Round } from "#/platform/chain/read-rounds";
import type { Logger } from "#/platform/logging/logger";
import type { ProblemBook } from "#/platform/problems/create-problems";

/** Signed prices: `collect` runs in a loop of its own, `load` gives the stored ones to the settlement, and
 * `findEvidence` asks again before a round is voided. */
export function createPrices(deps: {
  db: SqliteDatabase;
  client: ChainClient;
  logger: Logger;
  problems: ProblemBook;
  deployments: Deployment[];
  pythApiKey: string | undefined;
}) {
  const { db, client, logger, problems, deployments, pythApiKey } = deps;
  const store = createSqlitePriceStore(db);
  const server = createHermes({ apiKey: pythApiKey });
  const load: LoadPricesFn = (deployment, round, boundary) =>
    store.load({ deployment, roundId: round.id, boundary }, questionOf(round, boundary));
  return {
    load,
    save: (
      deployment: Deployment,
      round: Round,
      boundary: "start" | "end",
      data: `0x${string}`[],
    ) =>
      store.save(
        { deployment, roundId: round.id, boundary },
        questionOf(round, boundary),
        data,
        Date.now(),
      ),
    findEvidence: createEvidenceFinder(server) satisfies FindEvidenceFn,
    collect: createPriceCollector({
      rounds: createRoundReader(client),
      server,
      store,
      deployments,
      reportProblem: problems.set,
      onError: (error, market) =>
        logger.error({ err: error, market }, "could not collect the prices of a market"),
      onStored: (details) => logger.info(details, "stored the prices of a round"),
      now: Date.now,
    }),
  };
}

const questionOf = (round: Round, boundary: "start" | "end") => ({
  second: Number(round[boundary]),
  feeds: feedsOf(round),
});
