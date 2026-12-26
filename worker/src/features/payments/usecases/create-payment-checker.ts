import type { Payment } from "../domain/payment";
import type { Block, CheckReads, MarketChain } from "../ports/market-chain";
import type { PaymentStore } from "../ports/payment-store";
import type { Problems } from "../ports/problems";
import type { AccountedResolver } from "./create-accounted-resolver";

const AT_ONCE = 10;
/** No new requests after this. One takes up to 10 seconds. */
const START_LIMIT_MS = 10_000;
/** Every request that is still open then is cancelled. A step has 25 seconds, and the rest is for the database. */
const DEADLINE_MS = 20_000;
/** The clocks of the server and the chain differ. The chain decides, this only saves requests. */
const CLOCK_MARGIN_S = 60;

/**
 * Ends payments that nobody could submit in time, also while their transaction is stuck, and finds payments that somebody
 * else has submitted to USDC directly. It sends nothing, so it needs no wallet.
 */
export function createPaymentChecker(deps: {
  store: PaymentStore;
  chain: MarketChain;
  problems: Problems;
  resolver: AccountedResolver;
  now: () => number;
  deadlineMs?: number;
}): () => Promise<void> {
  const { store, chain, problems, resolver, now, deadlineMs = DEADLINE_MS } = deps;
  /** Failed payments whose authorization has expired unused. After a restart each is checked once more. */
  const settled = new Set<string>();
  /** Reported as intercepted, and nobody has returned the money or found the authorization cancelled yet. */
  const intercepted = new Set<string>();
  /** The last payment that had its turn. The next step goes on after it, so that nobody waits forever. */
  let lastId = "";

  return async function step(): Promise<void> {
    const startedAt = now();
    const payments = store
      .toCheck(Math.floor(startedAt / 1000) + CLOCK_MARGIN_S)
      .filter(({ id }) => !settled.has(id));
    for (const id of intercepted) {
      if (payments.some((payment) => payment.id === id)) continue;
      intercepted.delete(id);
      problems.clear("payment_intercepted", id);
    }
    if (payments.length === 0) return;

    const deadline = new AbortController();
    const timer = setTimeout(
      () => deadline.abort(new Error("the check of payments took too long")),
      deadlineMs,
    );
    try {
      await checkInTurn(payments, startedAt, deadline.signal);
    } finally {
      clearTimeout(timer);
    }
  };

  async function checkInTurn(payments: Payment[], startedAt: number, signal: AbortSignal) {
    const reads = chain.until(signal);
    const block = await reads.latestBlock();
    const turns = [
      ...payments.filter(({ id }) => id > lastId),
      ...payments.filter(({ id }) => id <= lastId),
    ];
    const errors: unknown[] = [];
    for (let first = 0; first < turns.length; first += AT_ONCE) {
      if (now() - startedAt > START_LIMIT_MS) {
        // Not a success: when every step ends here, nobody would learn that payments are not checked.
        if (first === 0) throw new Error("no time was left to check any payment");
        break;
      }
      const group = turns.slice(first, first + AT_ONCE);
      lastId = group.at(-1)?.id ?? lastId;
      const results = await Promise.allSettled(
        group.map((payment) => check(payment, block, reads, signal)),
      );
      for (const result of results) if (result.status === "rejected") errors.push(result.reason);
    }
    // One payment that cannot be checked must not hide the others, and must not go unnoticed either.
    if (errors.length > 0) throw errors[0];
  }

  async function check(
    payment: Payment,
    block: Block,
    reads: CheckReads,
    signal: AbortSignal,
  ): Promise<void> {
    const { id, state } = payment;
    const hasFailed = state === "failed";
    const hasExpired = payment.validBefore * 1000n <= block.timestampMs;
    if (!hasFailed && !hasExpired) return;
    if (!chain.knows(payment)) {
      problems.report("unknown_market", payment.market);
      if (state === "queued") store.fail(id, "unknown_market");
      settled.add(id);
      return;
    }

    const [isAccounted, isUsed] = await Promise.all([
      reads.isAccounted(payment, block.number),
      reads.isUsed(payment, block.number),
    ]);
    // An answer that came too late changes nothing: this worker may have lost the lease by now.
    signal.throwIfAborted();
    if (isAccounted) {
      // The queue closes a payment that is on its way: it knows the transaction.
      if (state !== "sent") resolver.resolve(payment, block.number);
      return;
    }
    resolver.forget(payment);
    if (isUsed) {
      if (payment.reason !== "intercepted" && !store.fail(id, "intercepted")) return;
      intercepted.add(id);
      const { from, nonce, market } = payment;
      problems.report("payment_intercepted", id, { from, nonce, market });
      return;
    }
    if (!hasFailed) store.fail(id, "expired");
    else if (hasExpired) settled.add(id);
  }
}
