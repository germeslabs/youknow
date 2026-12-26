import type { ProfileState } from "../public/states";

type Hex = `0x${string}`;

/**
 * One imported set of credentials. Every import makes a new generation, and whatever was allowed for the old one is void.
 * A disconnect keeps the generation and itself ends all approvals and sessions, and a reconnect repeats every check.
 */
export type ProfileKey = { installationId: string; profileId: string; generation: number };

export type Profile = {
  key: ProfileKey;
  state: ProfileState;
  chainId: number;
  /** Chosen by the owner and never replaced by itself. */
  address: Hex | undefined;
  /** The owner's limit for one purchase, in USDC base units. */
  maxPrice: bigint;
};

/**
 * Who asks. Made only by the service from what the native host says about the process, never read from a message. A
 * `null` client is not proven: it may ask for the setup and the state, and nothing more.
 */
export type BoundCaller = {
  connectionId: string;
  client: "codex" | "claude-code" | null;
  profile: ProfileKey;
};
