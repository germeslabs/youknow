import type { Deployment } from "@youknow/shared";
import type { Round } from "#/platform/chain/read-rounds";

type Hex = `0x${string}`;

/** The signed prices of one boundary, if exactly the ones that this round needs are stored already. */
export type LoadPricesFn = (
  deployment: Deployment,
  round: Round,
  boundary: "start" | "end",
) => Hex[] | undefined;

/** What the oracle charges for both sets together. The price source wants exactly this amount. */
export type SettlementFeeFn = (
  deployment: Deployment,
  prices: { start: Hex[]; end: Hex[] },
  blockNumber: bigint,
) => Promise<bigint>;
