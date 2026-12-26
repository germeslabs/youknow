import type { Deployment } from "@youknow/shared";
import type { Boundary, Hex } from "../domain/price-set";

export type PriceKey = { deployment: Deployment; roundId: bigint; boundary: Boundary };

export type PriceStore = {
  has: (key: PriceKey) => boolean;
  /** Replaces what was stored for this boundary. */
  save: (key: PriceKey, second: number, data: Hex[], now: number) => void;
};
