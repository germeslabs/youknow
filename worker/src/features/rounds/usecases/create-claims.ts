import { type Deployment, EntryStatus, RoundStatus } from "@youknow/shared";
import { isClaimKey, payOut, refund, type RoundAction } from "../domain/action";
import { revealDeadline } from "../domain/reveal";
import type { ClaimAnswer, ClaimReader } from "../ports/claims";
import type { ClosedEntry, EntryLook } from "./create-entry-look";

/** Then somebody cannot be paid at all, for example because USDC has blocked the address. */
const FAILURES_TO_BLOCK = 5;

/**
 * Chooses the next refund or payout, the oldest round first. Nobody has to ask for their money. Must be asked last of
 * everything that uses the same look at the entries.
 */
export function createClaims(deps: {
  entries: EntryLook;
  reader: ClaimReader;
  reportProblem: (
    code: "claim_blocked",
    subject: string,
    isOpen: boolean,
    details?: Record<string, unknown>,
  ) => void;
  /** Called when one market fails and the work goes on with the others. */
  onError: (error: unknown, subject: string) => void;
}) {
  const { entries, reader, reportProblem, onError } = deps;
  /** How often a contract has refused each claim, before or after sending. Starts again after a restart. */
  const failures = new Map<string, number>();
  /** The nonces that are in `failures`. */
  const reverted = new Set<number>();
  /** Claims that are not tried any more, with the reason. */
  const blocked = new Map<string, string>();
  const isBlocked = ({ key }: RoundAction) => blocked.has(key);

  async function chooseAction(state: {
    block: { number: bigint; timestampMs: number };
    isDelayed: (actionKey: string) => boolean;
  }): Promise<RoundAction | undefined> {
    const { block, isDelayed } = state;
    // Every time, because a problem that is not reported any more counts as gone.
    for (const [key, reason] of blocked) reportBlocked(key, reason);
    const time = BigInt(Math.floor(block.timestampMs / 1_000));
    const found = (await entries.look(block)).filter((item) => mayClaim(item, time));

    const finished: ClosedEntry[] = [];
    const ready: { action: RoundAction; end: bigint; isRefund: boolean }[] = [];
    for (const [deployment, items] of Map.groupBy(found, (item) => item.deployment)) {
      try {
        const questions = items.map(({ entry }) => ({
          entryId: entry.id,
          buyers: entry.sold > 0n ? reader.buyersOf(deployment, entry.id) : [],
        }));
        const answers = await reader.claimable(deployment, questions, block.number);
        for (const [index, item] of items.entries()) {
          const answer = answers[index];
          if (!answer) throw new Error("the contract gave fewer answers than questions");
          forgetPaid(item, answer);
          const { end } = item.round;
          for (const { action, isRefund } of claimsOf(deployment, answer)) {
            ready.push({ action, end, isRefund });
          }
          if (isFinished(item, answer)) finished.push(item);
        }
      } catch (error) {
        onError(error, deployment.market);
      }
    }

    entries.finish(finished);

    const next = ready
      .toSorted((a, b) => Number(a.end - b.end) || Number(b.isRefund) - Number(a.isRefund))
      .find(({ action }) => !isBlocked(action) && !isDelayed(action.key));
    entries.setIdle(next === undefined);
    if (!next) return undefined;
    const { key } = next.action;
    return { ...next.action, onRejected: ({ reason }) => countFailure(key, reason) };
  }

  /**
   * Takes every mined failure of the wallet. The key comes from the database, so it also counts a claim that was signed
   * before a restart. A nonce counts once, although a chain reorganization can bring it back.
   */
  function onReverted({ actionKey, nonce }: { actionKey: string; nonce: number }): void {
    if (!isClaimKey(actionKey) || reverted.has(nonce)) return;
    reverted.add(nonce);
    countFailure(actionKey, "mined, but reverted");
  }

  return { chooseAction, onReverted };

  function claimsOf(deployment: Deployment, { entryId, refunds, isPayoutReady }: ClaimAnswer) {
    const claims = refunds
      .filter(({ state }) => state === "ready")
      .map(({ buyer }) => ({ action: refund(deployment, entryId, buyer), isRefund: true }));
    if (isPayoutReady) claims.push({ action: payOut(deployment, entryId), isRefund: false });
    return claims;
  }

  function countFailure(key: string, reason: string): void {
    const count = (failures.get(key) ?? 0) + 1;
    failures.set(key, count);
    if (count < FAILURES_TO_BLOCK) return;
    blocked.set(key, reason);
    // At once: the worker may stop before the next look.
    reportBlocked(key, reason);
  }

  /** Somebody else has made the payment, for example the participant. The alert is over. */
  function forgetPaid({ deployment, entry }: ClosedEntry, { refunds }: ClaimAnswer): void {
    const paid = refunds
      .filter(({ state }) => state === "refunded")
      .map(({ buyer }) => refund(deployment, entry.id, buyer));
    if (entry.payoutClaimed) paid.push(payOut(deployment, entry.id));
    for (const { key } of paid) {
      failures.delete(key);
      if (blocked.delete(key)) reportProblem("claim_blocked", key, false);
    }
  }

  function reportBlocked(key: string, reason: string): void {
    reportProblem("claim_blocked", key, true, { reason });
  }

  /** Paid out, scored and refunded to every buyer. An entry with a blocked claim is read on, to see when it is paid. */
  function isFinished({ entry, round }: ClosedEntry, answer: ClaimAnswer): boolean {
    const hasScore = entry.status !== EntryStatus.Committed || round.status === RoundStatus.Voided;
    const refunded = answer.refunds.filter(({ state }) => state === "refunded");
    // Fewer buyers than copies: the event reader will find the rest.
    return hasScore && entry.payoutClaimed && BigInt(refunded.length) >= entry.sold;
  }
}

/** Saves the questions about sold entries that wait for their reveal: nothing of them can be claimed yet. */
function mayClaim({ entry, round }: ClosedEntry, time: bigint): boolean {
  return (
    round.status === RoundStatus.Voided ||
    entry.status !== EntryStatus.Committed ||
    entry.sold === 0n ||
    time >= revealDeadline(round)
  );
}
