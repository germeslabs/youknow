import type { Result } from "../public/errors";
import type { ProfileKey } from "./profile";

type Hex = `0x${string}`;

/** What Coinbase itself enforces for the chosen address, proven by its active project and account rules. */
export type PolicyScope = {
  profile: ProfileKey;
  address: Hex;
  chainId: number;
  /** Changes with every change of a rule. */
  revision: string;
  /** Markets that may be paid, and the largest payment. */
  payments: { markets: readonly Hex[]; maxValue: bigint };
  /** Markets whose forecasts may be opened. An old market stays here after its payments end. */
  openings: { markets: readonly Hex[] };
};

/** `policy_unverified` when the evidence is not complete, `policy_denied` when a rule refuses. Read again before every signature. */
export type PolicyVerifier = {
  resolve: (profile: ProfileKey, address: Hex, signal: AbortSignal) => Promise<Result<PolicyScope>>;
};
