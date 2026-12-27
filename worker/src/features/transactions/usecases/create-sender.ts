import { firstFees, raisedFees } from "../domain/fees";
import { retryDelay } from "../domain/retries";
import type { Action, Attempt, ClosedTransaction } from "../domain/transaction";
import type { Block, WalletChain } from "../ports/chain";
import type { Problems } from "../ports/problems";
import type { TransactionStore } from "../ports/transaction-store";

export type ChooseActionFn = (state: {
  /** Read the contract at this block, not at `latest`: another node may be behind. */
  block: Block;
  /** An action that has just failed. Choose another one, so that it does not hold up the rest. */
  isDelayed: (actionKey: string) => boolean;
}) => Promise<Action | undefined>;

export type SenderEvent = (
  message: string,
  details: { action?: string; nonce: number; hash?: string; reason?: string },
) => void;

const defaultTiming = {
  receiptPollMs: 500,
  /** Then the step ends, and the next one goes on from the database. */
  receiptWaitMs: 10_000,
  rebroadcastMs: 30_000,
  raiseMs: 60_000,
  /** How long an unexplained nonce may last before it is somebody else's transaction. */
  foreignMs: 60_000,
  /** How long a node with a fresh block may show a used nonce as unused before the chain has dropped the transaction. */
  droppedMs: 60_000,
  /** All requests of one step together. Less than the 25 seconds that a stopping worker waits. */
  stepMs: 22_000,
  /** An older block means that the node is stuck. */
  freshBlockMs: 60_000,
};

const MAX_RAISES = 5;

type Wait = "node behind" | "foreign pending" | "nonce used" | "dropped";

/**
 * The only way to send from a wallet. Each step either moves the open transaction forward or starts a new one, and never
 * both. What must survive a crash is in the store; what is kept in memory here may start again.
 */
export function createSender(deps: {
  chain: WalletChain;
  store: TransactionStore;
  problems: Problems;
  chooseAction: ChooseActionFn;
  maxFeePerGas: bigint;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  onEvent: SenderEvent;
  /**
   * A transaction was mined and failed, although its simulation had passed. Also called for one that an earlier process
   * has signed, and again when a reorganization brings the same nonce back.
   */
  onReverted?: (transaction: { actionKey: string; nonce: number }) => void;
  timing?: Partial<typeof defaultTiming>;
}): () => Promise<void | "again"> {
  const { chain, store, problems, chooseAction, maxFeePerGas, now, sleep, onEvent, onReverted } =
    deps;
  const timing = { ...defaultTiming, ...deps.timing };
  const wallet = chain.address;
  const failures = new Map<string, { count: number; until: number }>();
  /** The open transaction as this process knows it. Nothing right after a start, so it is broadcast again at once. */
  let sending:
    | {
        nonce: number;
        urgent: boolean;
        raises: number;
        broadcastAt: number;
        attemptAt: number;
      }
    | undefined;
  /** Since when each observation holds. One that a step does not make again starts from zero. */
  let waits: Partial<Record<Wait, number>> = {};
  let previousWaits = waits;
  let gap: string | undefined;
  /** The nonce that somebody else took. The problem is over once this wallet has sent something again. */
  let takenNonce: string | undefined;
  /** The last action that the wallet could not pay for, and its balance then. */
  let unaffordable: { actionKey: string; balance: bigint } | undefined;
  /** Rejects when the step is out of time. */
  let timeout: Promise<never>;
  let stepEndsAt = 0;
  /** A transaction has succeeded in this step. There may be more to send, so the next step should not wait. */
  let hasSucceeded = false;

  return async function step(): Promise<void | "again"> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("the step took too long")), timing.stepMs);
    });
    // Nobody may be waiting for a request at that moment.
    timeout.catch(() => {});
    stepEndsAt = now() + timing.stepMs;
    previousWaits = waits;
    waits = {};
    hasSucceeded = false;
    try {
      await moveOn();
      return hasSucceeded ? "again" : undefined;
    } finally {
      clearTimeout(timer);
    }
  };

  /** Every request goes through here. After the deadline each one fails, so a late step cannot send anything. */
  function ask<Result>(request: Promise<Result>): Promise<Result> {
    return Promise.race([timeout, request]);
  }

  /** Whether every step for `ms` has seen the same thing. */
  function hasLasted(wait: Wait, ms: number): boolean {
    const since = previousWaits[wait] ?? now();
    waits[wait] = since;
    return now() - since >= ms;
  }

  async function moveOn(): Promise<void> {
    const block = await usableBlock();
    if (!block) return;

    const attempts = store.openAttempts();
    if (attempts.length > 0) return continueTransaction(attempts, block);

    sending = undefined;
    const nonce = await nextNonce(block);
    if (nonce === undefined) return;

    const action = await ask(chooseAction({ block, isDelayed }));
    if (action) await startTransaction(action, nonce, block);
  }

  /** Nothing when the node is stuck, or has not seen the last transaction of this wallet yet. */
  async function usableBlock(): Promise<Block | undefined> {
    const block = await ask(chain.latestBlock());
    if (now() - block.timestampMs > timing.freshBlockMs) {
      problems.report("rpc_behind", wallet, { block: String(block.number) });
      return undefined;
    }
    if (block.number < (store.lastUsed()?.blockNumber ?? 0n)) return nodeIsBehind();
    return block;
  }

  /** Normal for a moment, because different nodes answer. A problem when it lasts. */
  function nodeIsBehind(): undefined {
    if (hasLasted("node behind", timing.freshBlockMs)) problems.report("rpc_behind", wallet);
  }

  function nodeIsCurrent(): void {
    problems.clear("rpc_behind", wallet);
  }

  async function nextNonce(block: Block): Promise<number | undefined> {
    const nonce = await ask(chain.transactionCount(block.number));
    if (nonce <= (store.lastUsed()?.nonce ?? -1)) {
      await waitForDropped(nonce);
      return undefined;
    }
    nothingIsDropped();

    const pending = await ask(chain.transactionCount("pending"));
    // Mined transactions count as pending too, so a lower number comes from a node that is behind.
    if (pending < nonce) return nodeIsBehind();
    nodeIsCurrent();

    // More transactions are waiting than this worker knows of: somebody else uses the key, or the database is old.
    if (pending > nonce) {
      if (hasLasted("foreign pending", timing.foreignMs)) {
        problems.report("foreign_transaction", wallet, { nonce });
      }
      return undefined;
    }
    problems.clear("foreign_transaction", wallet);
    return nonce;
  }

  /**
   * The node has the block with the last transaction, and still counts fewer of them. When this lasts, the chain was
   * reorganized and a mined transaction is gone. `nonce` is the first one missing. The next step broadcasts it again.
   */
  async function waitForDropped(nonce: number): Promise<void> {
    if (!hasLasted("dropped", timing.droppedMs)) return;
    const action = store.actionOf(nonce);
    if (action === undefined || (await isDoneElsewhere(action, nonce))) return reportGap(nonce);
    const result = store.reopen(nonce);
    if (result === "lease lost") return onEvent("not reopened", { nonce, reason: result });
    if (result === "not safe") return reportGap(nonce);
    nothingIsDropped();
    problems.report("transaction_dropped", wallet, { nonce });
  }

  function nothingIsDropped(): void {
    if (gap) problems.clear("nonce_gap", gap);
    gap = undefined;
  }

  /** A person has to fill exactly this nonce, so another nonce is another problem. */
  function reportGap(nonce: number): void {
    const subject = `${wallet} nonce ${nonce}`;
    if (gap !== subject) nothingIsDropped();
    gap = subject;
    problems.report("nonce_gap", subject);
  }

  /**
   * Whether the same action has succeeded with another nonce. A transaction that lost its nonce to somebody else is still
   * public, and after a chain reorganization it can be mined after all.
   */
  async function isDoneElsewhere(actionKey: string, nonce: number): Promise<boolean> {
    const hashes = store.otherAttempts(actionKey, nonce);
    const receipts = await Promise.all(hashes.map((hash) => ask(chain.receipt(hash))));
    return receipts.some((receipt) => receipt?.succeeded);
  }

  async function startTransaction(action: Action, nonce: number, block: Block): Promise<void> {
    const { key, call, urgent } = action;
    const simulation = await ask(chain.simulate(call, block.number));
    if ("unfunded" in simulation) {
      return cannotPay(key, urgent, await ask(chain.balance(block.number)));
    }
    if ("rejectedWith" in simulation) {
      const reason = simulation.rejectedWith;
      if (action.doneErrors.includes(reason)) {
        succeed(key);
        // Whoever chooses actions sees the new state soon. Until then, do not ask the node about this one every second.
        failures.set(key, { count: 0, until: now() + retryDelay(1, urgent) });
        return onEvent("already done", { action: key, nonce, reason });
      }
      onEvent("rejected before sending", { action: key, nonce, reason });
      if (!simulation.byNode) action.onRejected?.({ reason, blockNumber: block.number });
      return fail(key, urgent);
    }

    const price = { baseFee: block.baseFee, priorityFee: await ask(chain.priorityFee()) };
    const fees = firstFees(price, maxFeePerGas);
    if (!fees) {
      return problems.report("gas_price_high", wallet, { limit: String(maxFeePerGas) });
    }
    problems.clear("gas_price_high", wallet);

    const gas = simulation.gas + simulation.gas / 4n;
    const transaction = { ...call, nonce, gas, fees };
    const [balance, dataFee] = await Promise.all([
      ask(chain.balance(block.number)),
      ask(chain.dataFee(transaction)),
    ]);
    if (balance < call.value + gas * fees.maxFeePerGas + dataFee) {
      return cannotPay(key, urgent, balance);
    }
    canPay(key, balance);

    const signed = await ask(chain.sign(transaction));
    const attempt: Attempt = { ...signed, nonce, actionKey: key };
    if (!save(attempt)) return;
    sending = { nonce, urgent, raises: 0, broadcastAt: now(), attemptAt: now() };
    onEvent("sending", { action: key, nonce, hash: attempt.hash });
    await broadcast(attempt);
    await waitForReceipt([attempt]);
  }

  async function continueTransaction(attempts: Attempt[], block: Block): Promise<void> {
    if (await closeIfMined(attempts)) return;
    const newest = attempts.at(-1);
    if (!newest) return;
    const { nonce, actionKey } = newest;

    const count = await ask(chain.transactionCount(block.number));
    nodeIsCurrent();
    // An earlier transaction is gone, and without it this one can never be mined, whatever the fee.
    if (count < nonce) return waitForDropped(count);
    if (count > nonce) {
      nothingIsDropped();
      // The receipt of one of the attempts may come late. After that, the nonce went to somebody else's transaction.
      if (!hasLasted("nonce used", timing.foreignMs)) return;
      if (!close({ nonce, actionKey, outcome: "superseded", blockNumber: block.number })) return;
      takenNonce = `${wallet} nonce ${nonce}`;
      problems.report("foreign_transaction", takenNonce);
      return;
    }
    if (await isDoneElsewhere(actionKey, nonce)) return reportGap(nonce);
    // Only here is it certain. Clearing a gap that is still there would report it again at every step.
    nothingIsDropped();

    if (sending?.nonce !== nonce) {
      // Nobody knows any more whether it is urgent, so it is.
      sending = { nonce, urgent: true, raises: 0, broadcastAt: now(), attemptAt: now() };
      onEvent("broadcasting again after a restart", {
        action: actionKey,
        nonce,
        hash: newest.hash,
      });
      await broadcast(newest);
      return waitForReceipt(attempts);
    }

    if (now() - sending.attemptAt >= timing.raiseMs) {
      const raised = sending.raises < MAX_RAISES ? await raiseFees(newest, block) : undefined;
      if (raised === "lease lost") return;
      if (raised) {
        sending = {
          ...sending,
          raises: sending.raises + 1,
          broadcastAt: now(),
          attemptAt: now(),
        };
        onEvent("sending with a higher fee", { action: actionKey, nonce, hash: raised.hash });
        await broadcast(raised);
        return waitForReceipt([...attempts, raised]);
      }
      problems.report("transaction_stuck", wallet, { action: actionKey, nonce, hash: newest.hash });
    }
    if (now() - sending.broadcastAt >= timing.rebroadcastMs) {
      sending.broadcastAt = now();
      await broadcast(newest);
    }
    await waitForReceipt(attempts);
  }

  /** Nothing when the fee would go above the limit. */
  async function raiseFees(newest: Attempt, block: Block) {
    const price = { baseFee: block.baseFee, priorityFee: await ask(chain.priorityFee()) };
    const signed = await ask(
      chain.signAgain(newest.signedBytes, (previous) => raisedFees(previous, price, maxFeePerGas)),
    );
    if (!signed) return undefined;
    const attempt: Attempt = { ...signed, nonce: newest.nonce, actionKey: newest.actionKey };
    return save(attempt) ? attempt : "lease lost";
  }

  function save(attempt: Attempt): boolean {
    const result = store.add(attempt, now());
    if (result === "added") return true;
    onEvent("not sent", { action: attempt.actionKey, nonce: attempt.nonce, reason: result });
    return false;
  }

  /** An error says nothing about the transaction: the node may have taken it. The receipt will tell. */
  async function broadcast(attempt: Attempt): Promise<void> {
    try {
      await ask(chain.broadcast(attempt.signedBytes));
    } catch (error) {
      const { actionKey: action, nonce, hash } = attempt;
      const reason = error instanceof Error ? error.message : "unknown error";
      onEvent("the node did not confirm the broadcast", { action, nonce, hash, reason });
    }
  }

  async function waitForReceipt(attempts: Attempt[]): Promise<void> {
    // Leaves time for the last requests, so that an ordinary wait does not end in an error.
    const deadline = Math.min(now() + timing.receiptWaitMs, stepEndsAt - 5_000);
    while (!(await closeIfMined(attempts)) && now() < deadline) {
      await sleep(timing.receiptPollMs);
    }
  }

  /** Any attempt may be the one that was mined. */
  async function closeIfMined(attempts: Attempt[]): Promise<boolean> {
    const receipts = await Promise.all(
      attempts.map(async (attempt) => ({
        attempt,
        receipt: await ask(chain.receipt(attempt.hash)),
      })),
    );
    for (const { attempt, receipt } of receipts) {
      if (!receipt) continue;
      const { nonce, actionKey, hash } = attempt;
      const known = sending?.nonce === nonce ? sending : undefined;
      const outcome = receipt.succeeded ? "succeeded" : "reverted";
      const { blockNumber, logs } = receipt;
      if (!close({ nonce, actionKey, outcome, hash, blockNumber, logs })) return true;
      if (receipt.succeeded) {
        succeed(actionKey);
        hasSucceeded = true;
      } else {
        fail(actionKey, known?.urgent ?? true);
        onReverted?.({ actionKey, nonce });
      }
      return true;
    }
    return false;
  }

  function close(transaction: ClosedTransaction): boolean {
    const { actionKey: action, nonce, hash, outcome } = transaction;
    const result = store.close(transaction, now());
    if (result === "lease lost") {
      onEvent("not closed", { action, nonce, reason: result });
      return false;
    }
    sending = undefined;
    problems.clear("transaction_stuck", wallet);
    problems.clear("transaction_dropped", wallet);
    if (takenNonce) problems.clear("foreign_transaction", takenNonce);
    takenNonce = undefined;
    onEvent(outcome, { action, nonce, ...(hash ? { hash } : {}) });
    return true;
  }

  /** Only this action waits: a cheaper one may still be affordable. */
  function cannotPay(actionKey: string, urgent: boolean, balance: bigint): void {
    unaffordable = { actionKey, balance };
    problems.report("gas_empty", wallet);
    fail(actionKey, urgent);
  }

  /** A cheaper action does not end the problem. It ends with a top-up, or when the same action is affordable again. */
  function canPay(actionKey: string, balance: bigint): void {
    if (unaffordable && unaffordable.actionKey !== actionKey && balance <= unaffordable.balance) {
      return;
    }
    unaffordable = undefined;
    problems.clear("gas_empty", wallet);
  }

  function isDelayed(actionKey: string): boolean {
    return now() < (failures.get(actionKey)?.until ?? 0);
  }

  function succeed(actionKey: string): void {
    failures.delete(actionKey);
    problems.clear("action_failing", actionKey);
  }

  function fail(actionKey: string, urgent: boolean): void {
    const count = (failures.get(actionKey)?.count ?? 0) + 1;
    failures.set(actionKey, { count, until: now() + retryDelay(count, urgent) });
    if (count >= 3) problems.report("action_failing", actionKey);
  }
}
