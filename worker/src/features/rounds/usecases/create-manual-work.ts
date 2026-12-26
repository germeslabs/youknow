import { type Deployment, EntryStatus, RoundStatus } from "@youknow/shared";
import { feedsOf, type Round, type RoundReader } from "#/platform/chain/read-rounds";
import { revealForecast, type RoundAction, settleRound } from "../domain/action";
import { revealDeadline } from "../domain/reveal";
import type { Forecasts } from "../ports/forecasts";
import type { FindEvidenceFn } from "../ports/price-evidence";
import type { LoadPricesFn, SettlementFeeFn } from "../ports/prices";
import { matchForecast } from "./match-forecast";

export type ManualAction = {
  action: RoundAction;
  /** The state at this block allows the action, so it is simulated at the same one. */
  blockNumber: bigint;
};

/**
 * Prepares what a person does when the worker cannot: the contract accepts both calls from anyone. Every error is a
 * sentence for that person. None of them holds a forecast.
 */
export function createManualWork(deps: {
  reader: RoundReader;
  loadPrices: LoadPricesFn;
  findEvidence: FindEvidenceFn;
  settlementFee: SettlementFeeFn;
  forecasts: Forecasts;
}) {
  const { reader, loadPrices, findEvidence, settlementFee, forecasts } = deps;

  return {
    settle: async (deployment: Deployment, roundId: bigint): Promise<ManualAction> => {
      const { number: blockNumber, time } = await reader.latestBlock();
      const round = await readRound(deployment, roundId, blockNumber);
      if (round.status === RoundStatus.Settled) throw new Error("The round is already settled");
      if (round.status === RoundStatus.Voided) throw new Error("The round is voided");
      if (time < round.end) throw new Error(`The round ends at ${timeOf(round.end)}`);

      const [start, end] = await Promise.all([
        getPrices(deployment, round, "start", time),
        getPrices(deployment, round, "end", time),
      ]);
      const fee = await settlementFee(deployment, { start, end }, blockNumber);
      return { action: settleRound(deployment, roundId, { start, end, fee }), blockNumber };
    },

    /** The same checks as in the worker, and no way around them: the call itself publishes the forecast. */
    reveal: async (deployment: Deployment, entryId: bigint): Promise<ManualAction> => {
      const { number: blockNumber, time } = await reader.latestBlock();
      const [entry] = await reader.entries(deployment, [entryId], blockNumber);
      if (!entry || entry.status === EntryStatus.None) throw new Error("There is no such entry");
      if (entry.status !== EntryStatus.Committed) throw new Error("The entry already has a score");
      const round = await readRound(deployment, entry.roundId, blockNumber);
      if (round.status !== RoundStatus.Settled) {
        throw new Error(`Round ${round.id} is not settled, so nothing may be revealed`);
      }
      const deadline = revealDeadline(round);
      if (time >= deadline) throw new Error(`The time to reveal ended at ${timeOf(deadline)}`);

      const match = matchForecast(forecasts, { deployment, entry, round });
      if ("reason" in match) {
        throw new Error(`The server cannot reveal this entry: ${match.reason}`);
      }
      return { action: revealForecast(deployment, entryId, match.forecast), blockNumber };
    },
  };

  async function readRound(deployment: Deployment, id: bigint, block: bigint): Promise<Round> {
    const [round] = await reader.rounds(deployment, [id], block);
    if (!round || round.status === RoundStatus.None) throw new Error("There is no such round");
    return round;
  }

  async function getPrices(
    deployment: Deployment,
    round: Round,
    boundary: "start" | "end",
    time: bigint,
  ) {
    const stored = loadPrices(deployment, round, boundary);
    if (stored) return stored;
    const found = await findEvidence(feedsOf(round), Number(round[boundary]), Number(time));
    if (found.kind === "found") return found.data;
    throw new Error(`No ${boundary} price of the round: ${explanations[found.kind]}`);
  }
}

const explanations = {
  none: "Hermes says that it does not exist",
  late: "the first one came too late for the contract",
  unclear: "Hermes has no current price of these feeds either",
  unknown: "Hermes refused the key, did not answer or answered about something else",
};

const timeOf = (second: bigint) => new Date(Number(second) * 1_000).toISOString();
