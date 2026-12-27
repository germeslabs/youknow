import { setTimeout as sleep } from "node:timers/promises";
import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import type { LocalAccount } from "viem";
import {
  createSqliteTransactionStore,
  type TransactionHooks,
} from "#/features/transactions/adapters/sqlite-transaction-store";
import { createViemWalletChain } from "#/features/transactions/adapters/viem-wallet-chain";
import { type ChooseActionFn, createSender } from "#/features/transactions/usecases/create-sender";
import type { ChainClient } from "#/platform/chain/client";
import { pythErrors } from "#/platform/chain/pyth-errors";
import type { Logger } from "#/platform/logging/logger";
import type { ProblemBook } from "#/platform/problems/create-problems";
import type { StepContext } from "./loops";

export type SenderSettings = {
  accounts: { organizer: LocalAccount; relayer: LocalAccount };
  market: Deployment;
  maxFeePerGas: bigint;
};

/** Binds the transaction queue of one wallet to the node, the database and the log. */
export function createSenderStep(deps: {
  db: SqliteDatabase;
  client: ChainClient;
  logger: Logger;
  problems: ProblemBook;
  sending: SenderSettings;
  account: LocalAccount;
  chooseAction: ChooseActionFn;
  /** Changes of other tables that belong to the same database transaction as the rows of the queue. */
  hooks?: TransactionHooks;
  onReverted?: Parameters<typeof createSender>[0]["onReverted"];
}): (context: StepContext) => Promise<void | "again"> {
  const { db, client, logger, problems, sending, account, chooseAction, hooks, onReverted } = deps;
  const { chainId, abi } = sending.market;
  let holdsLease = () => false;

  const send = createSender({
    chain: createViemWalletChain({
      client,
      chainId,
      account,
      errorAbi: [...youKnowMarketAbis[abi], ...pythErrors],
    }),
    store: createSqliteTransactionStore({
      db,
      chainId,
      wallet: account.address,
      holdsLease: () => holdsLease(),
      ...(hooks ? { hooks } : {}),
    }),
    problems,
    chooseAction,
    ...(onReverted ? { onReverted } : {}),
    maxFeePerGas: sending.maxFeePerGas,
    now: Date.now,
    sleep: async (ms) => {
      await sleep(ms);
    },
    onEvent: (message, details) => {
      const isBad = details.reason !== undefined || message === "reverted";
      logger[isBad ? "warn" : "info"](details, `transaction: ${message}`);
    },
  });
  return (context) => {
    holdsLease = context.holdsLease;
    return send();
  };
}
