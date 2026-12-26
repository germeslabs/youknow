import type { Deployment } from "@youknow/shared";
import type { Boundary, Hex } from "../domain/price-set";

export type PriceKey = { deployment: Deployment; roundId: bigint; boundary: Boundary };

/** What the contract asks the price source for. A chain reorganization can put another round under the same id. */
export type PriceQuestion = { second: number; feeds: readonly Hex[] };

export type PriceStore = {
  /** Whether exactly these prices are stored, and not the ones of another second or other feeds. */
  has: (key: PriceKey, question: PriceQuestion) => boolean;
  /** The same, with the prices. */
  load: (key: PriceKey, question: PriceQuestion) => Hex[] | undefined;
  /** Replaces what was stored for this boundary. */
  save: (key: PriceKey, question: PriceQuestion, data: Hex[], now: number) => void;
};
