import type { Deployment } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import { createHermes } from "#/features/prices/adapters/hermes";
import { createSqlitePriceStore } from "#/features/prices/adapters/sqlite-price-store";
import { createPriceCollector } from "#/features/prices/usecases/create-price-collector";
import type { LoadPricesFn } from "#/features/rounds/ports/prices";
import type { ChainClient } from "#/platform/chain/client";
import { createRoundReader, feedsOf } from "#/platform/chain/read-rounds";
import type { Logger } from "#/platform/logging/logger";
import { createProblemLog } from "#/platform/logging/problem-log";

/** Signed prices: `collect` runs in a loop of its own, `load` gives the stored ones to the settlement. */
export function createPrices(deps: {
  db: SqliteDatabase;
  client: ChainClient;
  logger: Logger;
  deployments: Deployment[];
  pythApiKey: string | undefined;
}) {
  const { db, client, logger, deployments, pythApiKey } = deps;
  const store = createSqlitePriceStore(db);
  const load: LoadPricesFn = (deployment, round, boundary) =>
    store.load(
      { deployment, roundId: round.id, boundary },
      { second: Number(round[boundary]), feeds: feedsOf(round) },
    );
  return {
    load,
    collect: createPriceCollector({
      rounds: createRoundReader(client),
      server: createHermes({ apiKey: pythApiKey }),
      store,
      deployments,
      reportProblem: createProblemLog(logger),
      onError: (error, market) =>
        logger.error({ err: error, market }, "could not collect the prices of a market"),
      onStored: (details) => logger.info(details, "stored the prices of a round"),
      now: Date.now,
    }),
  };
}
