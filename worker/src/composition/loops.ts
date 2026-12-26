import type { Deployment } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import { createProblemLog } from "#/features/events/adapters/log-problems";
import { createSqliteEventStore } from "#/features/events/adapters/sqlite-event-store";
import { createViemEventSource } from "#/features/events/adapters/viem-event-source";
import { createEventReader } from "#/features/events/usecases/create-event-reader";
import { createDeploymentSearch } from "#/platform/chain/check-deployments";
import type { ChainClient } from "#/platform/chain/client";
import type { Logger } from "#/platform/logging/logger";
import { firstAction } from "./first-action";
import { createPayments } from "./payments";
import { createPrices } from "./prices";
import { createRounds } from "./rounds";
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
  let holdsLease = () => false;
  const payments = createPayments({
    db,
    client,
    logger,
    deployments,
    relayer: sending?.accounts.relayer.address,
    holdsLease: () => holdsLease(),
  });
  const prices = createPrices({ db, client, logger, deployments, pythApiKey });
  const createSenders = (settings: SenderSettings) =>
    createSenderLoops({
      db,
      client,
      logger,
      sending: settings,
      payments: payments.sender,
      rounds: createRounds({
        db,
        client,
        logger,
        deployments,
        configured,
        sending: settings,
        series,
        loadPrices: prices.load,
      }),
    });
  const loops: LoopDefinition[] = [
    // Copies contract events into the database. When to change the pause: docs/specs/worker-events.md, section 3.
    { name: "events", intervalMs: 10_000, step: readEvents },
    // Gets the missing signed prices of open rounds.
    { name: "prices", intervalMs: 3_000, step: prices.collect },
    // Ends payments that are late and finds the ones that somebody else has submitted.
    { name: "payments", intervalMs: 5_000, step: payments.check },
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
    ...(sending ? createSenders(sending) : []),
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
  rounds: ReturnType<typeof createRounds>;
}): LoopDefinition[] {
  const { payments, rounds, ...common } = deps;
  const { organizer, relayer } = deps.sending.accounts;
  return [
    // Sends from the organizer wallet: opens, settles, voids and marks.
    {
      name: "organizer",
      intervalMs: 3_000,
      step: createSenderStep({
        ...common,
        account: organizer,
        chooseAction: firstAction([rounds.organizer, rounds.marks]),
      }),
    },
    // Reports sold entries that may miss their reveal, also while the relayer waits for something else.
    { name: "reveal-watch", intervalMs: 10_000, step: rounds.watchReveals },
    // Sends from the relayer wallet: payments, reveals, refunds and payouts.
    {
      name: "relayer",
      intervalMs: 1_000,
      step: createSenderStep({
        ...common,
        account: relayer,
        // The order is in docs/specs/worker.md, section 4.
        chooseAction: firstAction([
          rounds.urgentReveals,
          payments.chooseAction,
          rounds.reveals,
          rounds.claims.chooseAction,
        ]),
        hooks: payments.hooks,
        onReverted: rounds.claims.onReverted,
      }),
    },
  ];
}
