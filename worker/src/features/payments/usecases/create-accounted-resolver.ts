import type { Payment } from "../domain/payment";
import type { PaymentStore } from "../ports/payment-store";
import type { Problems } from "../ports/problems";

/**
 * Finds out what became of a payment that the contract has accounted for. The contract does not say whether it made an
 * entry, a purchase or a return, and a buyer whose payment was returned may have bought the same entry in another way. So
 * the answer comes from the events, once they are stored up to a block that shows the payment as accounted.
 *
 * Ask the contract again before every call: a chain reorganization can undo what an earlier block showed.
 */
export function createAccountedResolver(deps: { store: PaymentStore; problems: Problems }) {
  const { store, problems } = deps;
  /** The first block of an unbroken row of answers that the payment is accounted for. Its event is not later. */
  const seenAt = new Map<string, bigint>();

  function forget(id: string): void {
    seenAt.delete(id);
    problems.clear("payment_unclear", id);
  }

  return {
    /** The contract says at this block that the payment is accounted for. */
    resolve: (payment: Payment, blockNumber: bigint): void => {
      const { id } = payment;
      const block = seenAt.get(id) ?? blockNumber;
      seenAt.set(id, block);
      if ((store.eventsUpTo(payment) ?? -1n) < block) return;

      const result = store.accountedResult(payment);
      if (result.found === "nothing") {
        // A reorganization may have moved the event to a later block, so wait for the events up to this one.
        seenAt.set(id, blockNumber);
        return problems.report("payment_unclear", id);
      }
      const isSaved =
        result.found === "returned" ? store.fail(id, "returned") : store.complete(id, result);
      if (isSaved) forget(id);
    },
    /** The contract says that the payment is not accounted for, whatever an earlier block showed. */
    forget: (payment: Payment): void => forget(payment.id),
  };
}

export type AccountedResolver = ReturnType<typeof createAccountedResolver>;
