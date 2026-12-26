import type { EventLog, PaymentAction } from "../domain/action";
import { actionKeyOf, paymentIdOf, type QueuedPayment, reasonToRefuse } from "../domain/payment";
import type { Block, MarketChain } from "../ports/market-chain";
import type { PaymentChanges, PaymentStore } from "../ports/payment-store";
import type { Problems } from "../ports/problems";
import type { AccountedResolver } from "./create-accounted-resolver";

/** Below this the relayer sends no payments. A missed reveal costs a seller the collateral, a payment costs nobody. */
const RESERVED_BALANCE = 500_000_000_000_000n;
/** An older block does not show that a rejection was final. */
const MAX_BLOCK_AGE_MS = 10_000;

/**
 * Chooses the next payment for the transaction queue, and keeps the state of payments in step with it. The queue calls
 * `hooks` inside the database transaction that changes its own rows.
 */
export function createPaymentSender(deps: {
  store: PaymentStore;
  changes: PaymentChanges;
  chain: MarketChain;
  problems: Problems;
  resolver: AccountedResolver;
  now: () => number;
}) {
  const { store, changes, chain, problems, resolver, now } = deps;
  /** The block of the first rejection. One is not final: a node that is behind rejects a valid payment. */
  const rejections = new Map<string, bigint>();
  let newestBlock = 0n;

  async function chooseAction(state: {
    block: Block;
    isDelayed: (actionKey: string) => boolean;
  }): Promise<PaymentAction | undefined> {
    const { block, isDelayed } = state;
    if (block.number > newestBlock) newestBlock = block.number;
    const queue = store.queued();
    if (queue.length === 0) return undefined;

    const balance = await chain.relayerBalance(block.number);
    if (balance < RESERVED_BALANCE) {
      problems.report("payments_paused", "relayer", { balance: String(balance) });
      return undefined;
    }
    problems.clear("payments_paused", "relayer");

    for (const payment of queue) {
      // The checker closes payments that are late or already accounted for.
      if (payment.validBefore * 1000n <= block.timestampMs) continue;
      if (isDelayed(actionKeyOf(payment.id)) || !canDecide(payment, block)) continue;
      if (!chain.knows(payment)) {
        problems.report("unknown_market", payment.market);
        continue;
      }
      const action = await prepare(payment, block);
      if (action) return action;
    }
    return undefined;
  }

  /** After a rejection the next answer may be final, so it must come from a newer and fresh block. */
  function canDecide(payment: QueuedPayment, block: Block): boolean {
    const rejectedAt = rejections.get(payment.id);
    if (rejectedAt === undefined) return true;
    const isNewest =
      block.number >= newestBlock && block.number >= (store.eventsUpTo(payment) ?? 0n);
    return block.number > rejectedAt && isNewest && now() - block.timestampMs <= MAX_BLOCK_AGE_MS;
  }

  async function prepare(payment: QueuedPayment, block: Block): Promise<PaymentAction | undefined> {
    const { id } = payment;
    if (resolver.isKnown(payment) || (await chain.isAccounted(payment, block.number))) {
      resolver.resolve(payment, block.number);
      return undefined;
    }
    const round = await chain.round(payment, block.number);
    if (!round) return undefined;
    const reason = reasonToRefuse(payment, round, store.forecastOf(payment));
    if (reason) {
      store.fail(id, reason);
      return undefined;
    }
    return {
      key: actionKeyOf(id),
      call: chain.encode(payment),
      doneErrors: [],
      urgent: true,
      onRejected: (rejection) => {
        if (!rejections.has(id)) {
          rejections.set(id, rejection.blockNumber);
        } else if (store.fail(id, `rejected: ${rejection.reason}`)) {
          rejections.delete(id);
        }
      },
    };
  }

  const hooks = {
    onFirstAttempt: ({ actionKey }: { actionKey: string }): void => {
      const id = paymentIdOf(actionKey);
      if (id === undefined) return;
      // Throwing undoes the whole database transaction, so nothing is broadcast.
      if (!changes.markSent(id)) throw new Error(`payment ${id} is not queued any more`);
      rejections.delete(id);
    },

    onClosed: (transaction: {
      actionKey: string;
      outcome: "succeeded" | "reverted" | "superseded";
      hash?: `0x${string}`;
      logs?: readonly EventLog[];
    }): void => {
      const { actionKey, outcome, hash, logs = [] } = transaction;
      const id = paymentIdOf(actionKey);
      if (id === undefined) return;
      const payment = changes.find(id);
      if (!payment) return;
      const { order } = payment;
      const entryId = order.kind === "buy" ? order.entryId : chain.entryIn(logs, payment);
      if (outcome === "succeeded" && hash && entryId !== undefined) {
        changes.markDone(id, { entryId, txHash: hash });
      } else {
        // Whether to send it again is decided from the contract, before the next attempt.
        changes.requeue(id);
      }
    },

    onReopened: (transaction: {
      actionKey: string;
      previousOutcome: "succeeded" | "reverted";
    }): void => {
      const id = paymentIdOf(transaction.actionKey);
      if (id === undefined) return;
      changes.markSentAgain(id, transaction.previousOutcome === "succeeded" ? "done" : "queued");
    },
  };

  return { chooseAction, hooks };
}
