import { youKnowMarketAbi1 } from "./you-know-market-1";

/** Every version that is deployed somewhere, by its number in `deployments.json`. Old ones stay: their rounds go on. */
export const youKnowMarketAbis = { 1: youKnowMarketAbi1 } as const;

export type AbiVersion = keyof typeof youKnowMarketAbis;
