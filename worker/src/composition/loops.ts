import type { Deployment } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import { createProblemLog } from "#/features/events/adapters/log-problems";
import { createSqliteEventStore } from "#/features/events/adapters/sqlite-event-store";
import { createViemEventSource } from "#/features/events/adapters/viem-event-source";
import { createEventReader } from "#/features/events/usecases/create-event-reader";
import { createHermes } from "#/features/prices/adapters/hermes";
import { createSqlitePriceStore } from "#/features/prices/adapters/sqlite-price-store";
import { createPriceCollector } from "#/features/prices/usecases/create-price-collector";
import { createSqliteRoundRequests } from "#/features/rounds/adapters/sqlite-round-requests";
import { createSettlementFee } from "#/features/rounds/adapters/viem-settlement-fee";
import { createOrganizerActions } from "#/features/rounds/usecases/create-organizer-actions";
import type { ChooseActionFn } from "#/features/transactions/usecases/create-sender";
import { createDeploymentSearch } from "#/platform/chain/check-deployments";
import type { ChainClient } from "#/platform/chain/client";
import { findMarketMistakes } from "#/platform/chain/check-market";
import { createRoundReader, feedsOf } from "#/platform/chain/read-rounds";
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

/**
 * The loops of the worker. Each one runs on its own: a slow or failing one does not hold up the others. The two senders
 * are there only when there is something to send from and a market to send to.
 */
export function createLoops(deps: {
  db: SqliteDatabase;
  client: ChainClient;
  logger: Logger;
  /** The markets whose contracts were found at the start. */
  deployments: Deployment[];
  /**
   * Every market in `shared/`, also one that the node has not shown at the start. The series must not open a round before
   * all of them have been read: the round may exist there already.
   */
  configured: Deployment[];
  pythApiKey: string | undefined;
  /** The hourly series. Not given when it is off. */
  series?: { lastStart: bigint };
  sending?: SenderSettings;
}): LoopDefinition[] {
  const { db, client, logger, configured, pythApiKey, series, sending } = deps;
  // The loop `deployments` adds to this list, and the others read it in every step.
  const deployments = [...deps.deployments];
  const readEvents = createEventReader({
    source: createViemEventSource(client, logger),
    store: createSqliteEventStore(db),
    deployments,
    reportProblem: createProblemLog(logger),
    onError: (error, market) => logger.error({ err: error, market }, "could not read a market"),
    now: Date.now,
  });
  const rounds = createRoundReader(client);
  const prices = createSqlitePriceStore(db);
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
    rounds,
    server: createHermes({ apiKey: pythApiKey }),
    store: prices,
    deployments,
    reportProblem: createProblems(logger),
    onError: (error, market) =>
      logger.error({ err: error, market }, "could not collect the prices of a market"),
    onStored: (details) => logger.info(details, "stored the prices of a round"),
    now: Date.now,
  });
  const senderLoops = (settings: SenderSettings) =>
    createSenderLoops({
      db,
      client,
      logger,
      sending: settings,
      payments: payments.sender,
      chooseOrganizerAction: createOrganizerActions({
        reader: rounds,
        loadPrices: (deployment, round, boundary) =>
          prices.load(
            { deployment, roundId: round.id, boundary },
            { second: Number(round[boundary]), feeds: feedsOf(round) },
          ),
        settlementFee: createSettlementFee(client),
        requests: createSqliteRoundRequests(db),
        findMistakes: (deployment) =>
          findMarketMistakes(client, deployment, {
            organizer: settings.accounts.organizer.address,
            relayer: settings.accounts.relayer.address,
          }),
        deployments: configured,
        watched: deployments,
        current: settings.market,
        ...(series ? { series } : {}),
        reportProblem: createProblems(logger),
        onError: (error, subject) =>
          logger.error({ err: error, subject }, "could not prepare the work on rounds"),
        now: Date.now,
      }),
    });
  const loops: LoopDefinition[] = [
    // Copies contract events into the database. When to change the pause: docs/specs/worker-events.md, section 3.
    { name: "events", intervalMs: 10_000, step: readEvents },
    // Gets the missing signed prices of open rounds.
    { name: "prices", intervalMs: 3_000, step: collectPrices },
    // Looks again for the markets that the node has not shown at the start.
    ...(deployments.length < configured.length
      ? [
          {
            name: "deployments",
            intervalMs: 30_000,
            step: createDeploymentSearch({ client, logger, all: configured, found: deployments }),
          },
        ]
      : []),
    // Ends payments that are late and finds the ones that somebody else has submitted.
    { name: "payments", intervalMs: 5_000, step: payments.check },
    ...(sending ? senderLoops(sending) : []),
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
  chooseOrganizerAction: ChooseActionFn;
  payments: ReturnType<typeof createPayments>["sender"];
}): LoopDefinition[] {
  const { payments, chooseOrganizerAction, ...common } = deps;
  const { organizer, relayer } = deps.sending.accounts;
  return [
    // Sends from the organizer wallet: opens, settles, voids and marks.
    {
      name: "organizer",
      intervalMs: 3_000,
      step: createSenderStep({
        ...common,
        account: organizer,
        chooseAction: chooseOrganizerAction,
      }),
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
