import type { Deployment } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import {
  createSqlitePaymentChanges,
  createSqlitePaymentStore,
} from "#/features/payments/adapters/sqlite-payment-store";
import { createViemMarketChain } from "#/features/payments/adapters/viem-market-chain";
import type { PaymentProblem } from "#/features/payments/ports/problems";
import { createAccountedResolver } from "#/features/payments/usecases/create-accounted-resolver";
import { createPaymentChecker } from "#/features/payments/usecases/create-payment-checker";
import { createPaymentSender } from "#/features/payments/usecases/create-payment-sender";
import { createLogProblems } from "#/features/transactions/adapters/log-problems";
import type { ChainClient } from "#/platform/chain/client";
import type { Logger } from "#/platform/logging/logger";

/** Signed payments: `check` runs in a loop of its own, `sender` belongs to the queue of the relayer. */
export function createPayments(deps: {
  db: SqliteDatabase;
  client: ChainClient;
  logger: Logger;
  deployments: Deployment[];
  relayer: `0x${string}` | undefined;
  holdsLease: () => boolean;
}) {
  const { db, client, logger, deployments, relayer, holdsLease } = deps;
  const store = createSqlitePaymentStore({ db, holdsLease });
  const chain = createViemMarketChain({ client, deployments, relayer });
  const problems = createLogProblems<PaymentProblem>(logger);
  const shared = {
    store,
    chain,
    problems,
    resolver: createAccountedResolver({ store, problems }),
    now: Date.now,
  };
  return {
    check: createPaymentChecker(shared),
    sender: createPaymentSender({ ...shared, changes: createSqlitePaymentChanges(db) }),
  };
}
