import type { Payment } from "../domain/payment";
import type { PaymentStore } from "../ports/payment-store";
import type { Problems } from "../ports/problems";

/**
 * Finds out what became of a payment that the contract has accounted for. The contract does not say whether it made an
 * entry, a purchase or a return, and a buyer whose payment was returned may have bought the same entry in another way. So
 * the answer comes from the events, once they are stored up to a block that shows the payment as accounted.
 */
export function createAccountedResolver(deps: { store: PaymentStore; problems: Problems }) {
  const { store, problems } = deps;
  /** The first block that showed the payment as accounted. Its event is not later. */
  const seenAt = new Map<string, bigint>();

  return {
    /** Such a payment needs no more questions to the node. */
    isKnown: (payment: Payment) => seenAt.has(payment.id),
    resolve: (payment: Payment, blockNumber: bigint): void => {
      const { id } = payment;
      const block = seenAt.get(id) ?? blockNumber;
      seenAt.set(id, block);
      if ((store.eventsUpTo(payment) ?? -1n) < block) return;

      const result = store.accountedResult(payment);
      if (result.found === "nothing") return problems.report("payment_unclear", id);
      const isSaved =
        result.found === "returned" ? store.fail(id, "returned") : store.complete(id, result);
      if (!isSaved) return;
      seenAt.delete(id);
      problems.clear("payment_unclear", id);
    },
  };
}

export type AccountedResolver = ReturnType<typeof createAccountedResolver>;
