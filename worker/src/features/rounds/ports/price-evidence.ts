import type { Deployment } from "@youknow/shared";

type Hex = `0x${string}`;

/**
 * What the price server says now about the prices of one boundary.
 * - `none`: the server finds no price, but it does find current prices of all these feeds, and old ones from before
 *   and after this second. One such answer can still be a short failure.
 * - `late`: the first price came too late for the contract.
 * - `unclear`: no price, but the server does not find the current or other old prices either, so this proves nothing.
 * - `unknown`: the server refused the key, did not answer, answered about something else, or may not have the price yet.
 */
export type PriceEvidence =
  | { kind: "found"; data: Hex[] }
  | { kind: "none" | "late" | "unclear" | "unknown" };

/** Always asks the server and never uses stored prices. `time`: the latest block, in seconds since 1970. */
export type FindEvidenceFn = (
  feeds: readonly Hex[],
  second: number,
  time: number,
) => Promise<PriceEvidence>;

export type SettlementTrial = {
  /** The name of the error with which a contract refuses to settle with these prices, or nothing when it accepts them. */
  rejection: (
    deployment: Deployment,
    roundId: bigint,
    prices: { start: Hex[]; end: Hex[]; fee: bigint },
    blockNumber: bigint,
  ) => Promise<string | undefined>;
};
