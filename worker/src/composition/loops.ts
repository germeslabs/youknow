import type { Deployment } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import { createProblemLog } from "#/features/events/adapters/log-problems";
import { createSqliteEventStore } from "#/features/events/adapters/sqlite-event-store";
import { createViemEventSource } from "#/features/events/adapters/viem-event-source";
import { createEventReader } from "#/features/events/usecases/create-event-reader";
import { createHermes } from "#/features/prices/adapters/hermes";
import { createSqlitePriceStore } from "#/features/prices/adapters/sqlite-price-store";
import { createPriceCollector } from "#/features/prices/usecases/create-price-collector";
import type { ChainClient } from "#/platform/chain/client";
import { createRoundReader } from "#/platform/chain/read-rounds";
import type { Logger } from "#/platform/logging/logger";
import { createProblemLog as createProblems } from "#/platform/logging/problem-log";
import { firstAction } from "./first-action";
import { createPayments } from "./payments";
import { createSenderStep, type SenderSettings } from "./sender-step";

export type StepContext = {
  /**
   * Whether this worker still holds the lease. A step may outlive it, so ask in the same database transaction that saves
   * anything a second worker must not repeat.
   */
  holdsLease: () => boolean;
};

export type LoopDefinition = {
  /** Also the name of the loop's row in `worker_status`. */
  name: string;
  intervalMs: number;
  /** Must finish within 25 seconds: that is all a stopping worker waits. */
  step: (context: StepContext) => Promise<void>;
};

const nothingToSendYet = async () => undefined;

/**
 * The loops of the worker. Each one runs on its own: a slow or failing one does not hold up the others. The two senders
 * are there only when there is something to send from and a market to send to.
 */
export function createLoops(deps: {
  db: SqliteDatabase;
  client: ChainClient;
  logger: Logger;
  deployments: Deployment[];
  pythApiKey: string | undefined;
  sending?: SenderSettings;
}): LoopDefinition[] {
  const { db, client, logger, deployments, pythApiKey, sending } = deps;
  const readEvents = createEventReader({
    source: createViemEventSource(client, logger),
    store: createSqliteEventStore(db),
    deployments,
    reportProblem: createProblemLog(logger),
    onError: (error, market) => logger.error({ err: error, market }, "could not read a market"),
    now: Date.now,
  });
  let holdsLease = () => false;
  const payments = createPayments({
    db,
    client,
    logger,
    deployments,
    relayer: sending?.accounts.relayer.address,
    holdsLease: () => holdsLease(),
  });
  const collectPrices = createPriceCollector({
    rounds: createRoundReader(client),
    server: createHermes({ apiKey: pythApiKey }),
    store: createSqlitePriceStore(db),
    deployments,
    reportProblem: createProblems(logger),
    onError: (error, market) =>
      logger.error({ err: error, market }, "could not collect the prices of a market"),
    onStored: (details) => logger.info(details, "stored the prices of a round"),
    now: Date.now,
  });
  const loops: LoopDefinition[] = [
    // Copies contract events into the database. When to change the pause: docs/specs/worker-events.md, section 3.
    { name: "events", intervalMs: 10_000, step: readEvents },
    // Gets the missing signed prices of open rounds.
    { name: "prices", intervalMs: 3_000, step: collectPrices },
    // Ends payments that are late and finds the ones that somebody else has submitted.
    { name: "payments", intervalMs: 5_000, step: payments.check },
    ...(sending
      ? createSenderLoops({ db, client, logger, sending, payments: payments.sender })
      : []),
  ];
  return loops.map((loop) => ({
    ...loop,
    step: (context) => {
      holdsLease = context.holdsLease;
      return loop.step(context);
    },
  }));
}

function createSenderLoops(deps: {
  db: SqliteDatabase;
  client: ChainClient;
  logger: Logger;
  sending: SenderSettings;
  payments: ReturnType<typeof createPayments>["sender"];
}): LoopDefinition[] {
  const { payments, ...common } = deps;
  const { organizer, relayer } = deps.sending.accounts;
  return [
    // Sends from the organizer wallet: opens, settles, voids and marks.
    {
      name: "organizer",
      intervalMs: 3_000,
      step: createSenderStep({ ...common, account: organizer, chooseAction: nothingToSendYet }),
    },
    // Sends from the relayer wallet: payments, reveals, refunds and payouts.
    {
      name: "relayer",
      intervalMs: 1_000,
      step: createSenderStep({
        ...common,
        account: relayer,
        // The order is in docs/specs/worker.md, section 4.
        chooseAction: firstAction([payments.chooseAction]),
        hooks: payments.hooks,
      }),
    },
  ];
}
