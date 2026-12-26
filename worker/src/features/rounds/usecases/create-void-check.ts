import type { Deployment } from "@youknow/shared";
import { zeroHash } from "viem";
import type { Round } from "#/platform/chain/read-rounds";
import type { FindEvidenceFn, SettlementTrial } from "../ports/price-evidence";
import type { LoadPricesFn, SettlementFeeFn } from "../ports/prices";

const CHECK_EVERY_MS = 60_000;

/**
 * Only these say that the right prices exist and the contract will never take them. The last one is Pyth's: it means the
 * same only for complete prices of the right second, and `found` is given only for such prices.
 */
const FINAL_ERRORS = new Set(["BadOraclePrice", "ExpoMismatch", "PriceFeedNotFoundWithinRange"]);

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
    roundId: bigint,
    boundary: "start" | "end",
    second: number,
    data: `0x${string}`[],
  ) => void;
  reportProblem: (code: "price_unclear", subject: string, isOpen: boolean) => void;
  now: () => number;
}) {
  const { loadPrices, findEvidence, settlementFee, trial, savePrices, reportProblem, now } = deps;
  const nextAt = new Map<string, number>();

  return {
    isDue: (deployment: Deployment, round: Round) =>
      now() >= (nextAt.get(subjectOf(deployment, round)) ?? 0),

    isHopeless: async (
      deployment: Deployment,
      round: Round,
      block: { number: bigint; time: bigint },
    ): Promise<boolean> => {
      const subject = subjectOf(deployment, round);
      nextAt.set(subject, now() + CHECK_EVERY_MS);
      const { id, assets, benchmark } = round;
      const feeds = benchmark === zeroHash ? [...assets] : [...assets, benchmark];
      const ask = (second: bigint) => findEvidence(feeds, Number(second), Number(block.time));
      const [start, end] = await Promise.all([ask(round.start), ask(round.end)]);

      const boundaries = [
        { name: "start", evidence: start },
        { name: "end", evidence: end },
      ] as const;
      reportProblem(
        "price_unclear",
        subject,
        boundaries.some(({ evidence }) => evidence.kind === "unclear"),
      );
      const isMissing = boundaries.some(
        ({ name, evidence }) =>
          evidence.kind === "late" ||
          // Prices that were stored once do exist, whatever the server says now.
          (evidence.kind === "none" && !loadPrices(deployment, id, name)),
      );
      if (isMissing) return true;
      if (start.kind !== "found" || end.kind !== "found") return false;

      const prices = { start: start.data, end: end.data };
      const fee = await settlementFee(deployment, prices, block.number);
      const error = await trial.rejection(deployment, id, { ...prices, fee }, block.number);
      if (error !== undefined) return FINAL_ERRORS.has(error);
      savePrices(deployment, id, "start", Number(round.start), prices.start);
      savePrices(deployment, id, "end", Number(round.end), prices.end);
      return false;
    },

    /** The round is settled or voided. */
    forget: (deployment: Deployment, round: Round) => {
      reportProblem("price_unclear", subjectOf(deployment, round), false);
    },
  };
}

export type VoidCheck = ReturnType<typeof createVoidCheck>;

const subjectOf = ({ market }: Deployment, { id }: Round) => `${market} round ${id}`;
