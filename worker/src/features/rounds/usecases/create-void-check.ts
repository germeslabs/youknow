import type { Deployment } from "@youknow/shared";
import { feedsOf, type Round } from "#/platform/chain/read-rounds";
import type { FindEvidenceFn, PriceEvidence, SettlementTrial } from "../ports/price-evidence";
import type { LoadPricesFn, SettlementFeeFn } from "../ports/prices";

type Hex = `0x${string}`;

const CHECK_EVERY_MS = 60_000;
/** The server must find no price in every check for so long. A short failure on its side can look the same. */
const MISSING_FOR_S = 30n * 60n;
/** A longer pause between two checks starts the time again: nobody knows what the server would have said. */
const LONGEST_PAUSE_S = 10n * 60n;
/** The clock of the chain can jump, so the time alone is not enough. */
const MISSING_CHECKS = 10;

/**
 * Only these say that the right prices exist and the contract will never take them. Pyth's `PriceFeedNotFoundWithinRange`
 * is not one of them: `found` prices are of the right second, so it means that the signed data is broken or incomplete.
 */
const FINAL_ERRORS = new Set(["BadOraclePrice", "ExpoMismatch"]);

/**
 * Says whether a round can never be settled. Voiding takes the compensation from buyers and the fee from sellers, so
 * every doubt means no. Must be asked only after the void delay, because older findings do not count.
 */
export function createVoidCheck(deps: {
  loadPrices: LoadPricesFn;
  findEvidence: FindEvidenceFn;
  settlementFee: SettlementFeeFn;
  trial: SettlementTrial;
  /** The new prices are good after all: the next step settles with them. */
  savePrices: (
    deployment: Deployment,
    round: Round,
    boundary: "start" | "end",
    data: Hex[],
  ) => void;
  reportProblem: (code: "price_unclear", subject: string, isOpen: boolean) => void;
  now: () => number;
}) {
  const { loadPrices, findEvidence, settlementFee, trial, savePrices, reportProblem, now } = deps;
  const nextAt = new Map<string, number>();
  /** Since which block time every check has found no price, by boundary. Starts again after a restart. */
  const missing = new Map<string, { since: bigint; last: bigint; checks: number }>();

  /** Whether the price has been missing for long enough. Any other answer in between starts the time again. */
  function isGone(boundary: string, evidence: PriceEvidence, time: bigint): boolean {
    if (evidence.kind !== "none") {
      missing.delete(boundary);
      return false;
    }
    const previous = missing.get(boundary);
    const isContinued = previous !== undefined && time - previous.last <= LONGEST_PAUSE_S;
    const { since, checks } = isContinued ? previous : { since: time, checks: 0 };
    missing.set(boundary, { since, last: time, checks: checks + 1 });
    return time - since >= MISSING_FOR_S && checks + 1 >= MISSING_CHECKS;
  }

  return {
    /** From when the round may be checked again. 0 for a round that was never checked. */
    nextAt: (deployment: Deployment, round: Round): number =>
      nextAt.get(subjectOf(deployment, round)) ?? 0,

    isHopeless: async (
      deployment: Deployment,
      round: Round,
      block: { number: bigint; time: bigint },
    ): Promise<boolean> => {
      const subject = subjectOf(deployment, round);
      nextAt.set(subject, now() + CHECK_EVERY_MS);
      const feeds = feedsOf(round);
      const ask = (second: bigint) => findEvidence(feeds, Number(second), Number(block.time));
      const [start, end] = await Promise.all([ask(round.start), ask(round.end)]);

      const boundaries = [
        {
          name: "start",
          evidence: start,
          isGone: isGone(boundaryOf(subject, round.start), start, block.time),
        },
        {
          name: "end",
          evidence: end,
          isGone: isGone(boundaryOf(subject, round.end), end, block.time),
        },
      ] as const;
      reportProblem(
        "price_unclear",
        subject,
        boundaries.some(({ evidence }) => evidence.kind === "unclear"),
      );
      const stored = {
        start: loadPrices(deployment, round, "start"),
        end: loadPrices(deployment, round, "end"),
      };
      const isMissing = boundaries.some(
        (item) =>
          // Prices that were stored once do exist, whatever the server says now.
          (item.isGone || item.evidence.kind === "late") && !stored[item.name],
      );
      if (isMissing) return true;
      const rejection = async (prices: { start: Hex[]; end: Hex[] }) => {
        const fee = await settlementFee(deployment, prices, block.number);
        return trial.rejection(deployment, round.id, { ...prices, fee }, block.number);
      };
      /** The settlement can be waiting only for cheaper gas, so the stored prices are tried before every other verdict. */
      const areStoredRefused = async () => {
        if (!stored.start || !stored.end) return true;
        const error = await rejection({ start: stored.start, end: stored.end });
        return error !== undefined && FINAL_ERRORS.has(error);
      };
      if (start.kind === "late" || end.kind === "late") {
        // The server contradicts the stored prices. Only the contract can say which ones are right.
        return stored.start !== undefined && stored.end !== undefined && areStoredRefused();
      }
      if (start.kind !== "found" || end.kind !== "found") return false;

      const prices = { start: start.data, end: end.data };
      const error = await rejection(prices);
      if (error !== undefined) return FINAL_ERRORS.has(error) && areStoredRefused();
      savePrices(deployment, round, "start", prices.start);
      savePrices(deployment, round, "end", prices.end);
      return false;
    },

    /** The round is settled or voided. */
    forget: (deployment: Deployment, round: Round) => {
      const subject = subjectOf(deployment, round);
      reportProblem("price_unclear", subject, false);
      for (const second of [round.start, round.end]) missing.delete(boundaryOf(subject, second));
    },
  };
}

export type VoidCheck = ReturnType<typeof createVoidCheck>;

const subjectOf = ({ market }: Deployment, { id }: Round) => `${market} round ${id}`;
/** With the second, because a chain reorganization can put another round under the same id. */
const boundaryOf = (subject: string, second: bigint) => `${subject} at ${second}`;
