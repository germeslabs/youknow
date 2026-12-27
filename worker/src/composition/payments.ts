import type { Deployment } from "@youknow/shared";
import type { SqliteDatabase } from "@youknow/shared/db";
import {
  createSqlitePaymentChanges,
  createSqlitePaymentStore,
} from "#/features/payments/adapters/sqlite-payment-store";
import { createViemMarketChain } from "#/features/payments/adapters/viem-market-chain";
import { createAccountedResolver } from "#/features/payments/usecases/create-accounted-resolver";
import { createPaymentChecker } from "#/features/payments/usecases/create-payment-checker";
import { createPaymentSender } from "#/features/payments/usecases/create-payment-sender";
import { firstFees } from "#/features/transactions/domain/fees";
import type { ChainClient } from "#/platform/chain/client";
import type { ProblemBook } from "#/platform/problems/create-problems";

/** Signed payments: `check` runs in a loop of its own, `sender` belongs to the queue of the relayer. */
export function createPayments(deps: {
  db: SqliteDatabase;
  client: ChainClient;
  problems: ProblemBook;
  deployments: Deployment[];
  relayer: `0x${string}` | undefined;
  /** The limit of the queue. Nothing without wallets: then nothing is sent. */
  maxFeePerGas: bigint | undefined;
  holdsLease: () => boolean;
}) {
  const { db, client, problems, deployments, relayer, maxFeePerGas = 0n, holdsLease } = deps;
  const store = createSqlitePaymentStore({ db, holdsLease });
  const chain = createViemMarketChain({ client, deployments, relayer });
  const shared = {
    store,
    chain,
    problems,
    resolver: createAccountedResolver({ store, problems }),
    now: Date.now,
  };
  return {
    check: createPaymentChecker(shared),
    sender: createPaymentSender({
      ...shared,
      changes: createSqlitePaymentChanges(db),
      isGasTooExpensive: async ({ baseFee }) => {
        const priorityFee = await client.estimateMaxPriorityFeePerGas({ chain: null });
        return firstFees({ baseFee, priorityFee }, maxFeePerGas) === undefined;
      },
    }),
  };
}
