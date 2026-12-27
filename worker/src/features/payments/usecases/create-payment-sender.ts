import type { EventLog, PaymentAction } from "../domain/action";
import {
  actionKeyOf,
  isAgreedEntry,
  paymentIdOf,
  type QueuedPayment,
  reasonToRefuse,
} from "../domain/payment";
import type { Block, MarketChain } from "../ports/market-chain";
import type { PaymentChanges, PaymentStore } from "../ports/payment-store";
import type { Problems } from "../ports/problems";
import type { AccountedResolver } from "./create-accounted-resolver";

/** Below this the relayer sends no payments. A missed reveal costs a seller the collateral, a payment costs nobody. */
const RESERVED_BALANCE = 500_000_000_000_000n;
/** These depend only on the signed payment itself, so another block cannot change them. */
const FINAL_REJECTIONS = new Set(["NonceNotForThisCommit", "NonceReservedForCommits"]);
/** How often to check the balance without a payment. The site waits for a minute. */
const READY_REFRESH_MS = 15_000;
/** An older block does not show that a rejection was final. */
const MAX_BLOCK_AGE_MS = 10_000;

type SendingBlock = Block & { baseFee: bigint };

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
  /** Whether the network asks for more than the relayer may pay. The queue then sends nothing. */
  isGasTooExpensive: (block: SendingBlock) => Promise<boolean>;
  now: () => number;
}) {
  const { store, changes, chain, problems, resolver, isGasTooExpensive, now } = deps;
  /** The block of the first rejection. One is not final: a node that is behind rejects a valid payment. */
  const rejections = new Map<string, bigint>();
  let newestBlock = 0n;
  let readyAt = 0;

  async function chooseAction(state: {
    block: SendingBlock;
    isDelayed: (actionKey: string) => boolean;
  }): Promise<PaymentAction | undefined> {
    const { block, isDelayed } = state;
    if (block.number > newestBlock) newestBlock = block.number;
    const queue = store.queued();
    if (queue.length === 0 && now() - readyAt < READY_REFRESH_MS) return undefined;
    if (!(await isReady(block))) return undefined;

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

  /** The site hears of it too: it takes no new payments while the relayer cannot send them. */
  async function isReady(block: SendingBlock): Promise<boolean> {
    const [balance, isTooExpensive] = await Promise.all([
      chain.relayerBalance(block.number),
      isGasTooExpensive(block),
    ]);
    if (balance < RESERVED_BALANCE) {
      problems.report("payments_paused", "relayer", { balance: String(balance) });
      return false;
    }
    if (isTooExpensive) {
      problems.report("payments_paused", "relayer", { reason: "the gas price is above the limit" });
      return false;
    }
    problems.clear("payments_paused", "relayer");
    readyAt = now();
    store.saveReady(readyAt);
    return true;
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
    if (await chain.isAccounted(payment, block.number)) {
      resolver.resolve(payment, block.number);
      return undefined;
    }
    resolver.forget(payment);
    const { order } = payment;
    if (order.kind === "buy") {
      const entry = await chain.entry(order.entryId, payment, block.number);
      // An unknown entry goes on to the simulation: the contract refuses it, and one rejection is not final.
      if (entry && !isAgreedEntry(payment, entry)) {
        store.refuse(id, "entry_changed");
        return undefined;
      }
    }
    const round = await chain.round(payment, block.number);
    if (!round) return undefined;
    const reason = reasonToRefuse(payment, round, store.forecastOf(payment));
    if (reason) {
      store.refuse(id, reason);
      return undefined;
    }
    return {
      key: actionKeyOf(id),
      call: chain.encode(payment),
      doneErrors: [],
      urgent: true,
      onRejected: (rejection) => {
        if (!rejections.has(id) && !FINAL_REJECTIONS.has(rejection.reason)) {
          rejections.set(id, rejection.blockNumber);
        } else if (store.refuse(id, `rejected: ${rejection.reason}`)) {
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
