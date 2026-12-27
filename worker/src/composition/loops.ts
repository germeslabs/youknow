import type { Deployment } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import { createSqliteEventStore } from "#/features/events/adapters/sqlite-event-store";
import { createViemEventSource } from "#/features/events/adapters/viem-event-source";
import { createEventReader } from "#/features/events/usecases/create-event-reader";
import { createBalanceWatch } from "#/features/transactions/usecases/create-balance-watch";
import { createDeploymentSearch } from "#/platform/chain/check-deployments";
import type { ChainClient } from "#/platform/chain/client";
import type { Logger } from "#/platform/logging/logger";
import { createProblems, type ProblemBook } from "#/platform/problems/create-problems";
import { oldestStep } from "#/platform/sqlite/worker-status";
import { firstAction } from "./first-action";
import { createPayments } from "./payments";
import { createPrices } from "./prices";
import { createRounds } from "./rounds";
import { createSenderStep, type SenderSettings } from "./sender-step";

/** A loop without a completed step for this long is failing. Longer than the longest pause between two steps. */
const LOOP_IS_LATE_MS = 90_000;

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
  /**
   * Must finish within 25 seconds: that is all a stopping worker waits. "again" asks for the next step without a pause.
   */
  step: (context: StepContext) => Promise<void | "again">;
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
  /** The market that needs both keys. Nothing before the first deployment. */
  current: Deployment | undefined;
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
  const { db, client, logger, configured, current, pythApiKey, series, sending } = deps;
  // The loop `deployments` adds to this list, and the others read it in every step.
  const deployments = [...deps.deployments];
  const problems = createProblems({ db, logger, now: Date.now });
  const readEvents = createEventReader({
    source: createViemEventSource(client, logger),
    store: createSqliteEventStore(db),
    deployments,
    reportProblem: problems.set,
    onError: (error, market) => logger.error({ err: error, market }, "could not read a market"),
    now: Date.now,
  });
  let holdsLease = () => false;
  const payments = createPayments({
    db,
    client,
    problems,
    deployments,
    relayer: sending?.accounts.relayer.address,
    maxFeePerGas: sending?.maxFeePerGas,
    holdsLease: () => holdsLease(),
  });
  const prices = createPrices({ db, client, logger, problems, deployments, pythApiKey });
  const createSenders = (settings: SenderSettings) =>
    createSenderLoops({
      db,
      client,
      logger,
      problems,
      sending: settings,
      payments: payments.sender,
      rounds: createRounds({
        db,
        client,
        logger,
        problems,
        deployments,
        configured,
        sending: settings,
        series,
        prices,
      }),
    });
  const loops: LoopDefinition[] = [
    // Copies contract events into the database. When to change the pause: docs/specs/worker-events.md, section 3.
    { name: "events", intervalMs: 3_000, step: readEvents },
    // Gets the missing signed prices of open rounds.
    { name: "prices", intervalMs: 3_000, step: prices.collect },
    // Ends payments that are late and finds the ones that somebody else has submitted.
    { name: "payments", intervalMs: 5_000, step: payments.check },
    // Reports what is wrong with the settings, and closes the problems that nobody reports any more.
    {
      name: "problems",
      intervalMs: 10_000,
      step: async () => {
        problems.set("no_wallet_keys", "settings", current !== undefined && !sending);
        problems.set("pyth_key_rejected", "settings", current !== undefined && !pythApiKey);
        problems.closeForgotten(Date.now() - oldestStep(db, working) < LOOP_IS_LATE_MS);
      },
    },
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
  const working = loops.map(({ name }) => name).filter((name) => name !== "problems");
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
  problems: ProblemBook;
  sending: SenderSettings;
  payments: ReturnType<typeof createPayments>["sender"];
  rounds: ReturnType<typeof createRounds>;
}): LoopDefinition[] {
  const { payments, rounds, ...common } = deps;
  const { organizer, relayer } = deps.sending.accounts;
  return [
    // Warns before a wallet runs out of ETH.
    {
      name: "balances",
      intervalMs: 60_000,
      step: createBalanceWatch({
        wallets: [organizer.address, relayer.address],
        readBalance: (address) => deps.client.getBalance({ address }),
        reportProblem: deps.problems.set,
      }),
    },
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
