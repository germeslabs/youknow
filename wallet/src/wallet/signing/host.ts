import { refuse, type Result } from "#/contracts/public";
import type { BoundCaller } from "#/contracts/service";

type Hex = `0x${string}`;

/**
 * What the owner sees and what may be signed after it, as plain JSON. There is no ready text or typed data in it: the
 * native side builds both the window and the signed data from these fields, so they cannot differ. Ids, amounts and times
 * inside `action` are decimal strings, addresses and hashes are in lower case.
 */
export type SigningRequest = {
  /** 32 hexadecimal digits, new for every question to the owner. */
  requestId: string;
  caller: BoundCaller;
  policyRevision: string;
  /** Unix seconds. After it the decision is void. */
  deadline: number;
  action: PayAction | OpenAction;
};

export type PayAction = {
  kind: "pay";
  orderId: string;
  entry: string;
  roundId: string;
  seller: Hex;
  commitHash: Hex;
  usdc: Hex;
  authorization: {
    from: Hex;
    to: Hex;
    value: string;
    validAfter: "0";
    validBefore: string;
    nonce: Hex;
  };
};

export type OpenAction = { kind: "open"; entry: string; buyer: Hex; expiresAt: string };

/** The native side: the window, the presence of the owner, one use of one decision, and the signing process of Coinbase. */
export type SigningHost = {
  /** `ok` once the owner has agreed. `consent_declined`, `consent_expired`, `cancelled`. */
  ask: (request: SigningRequest, signal: AbortSignal) => Promise<Result<void>>;
  /**
   * Compares the whole request with the one that the owner has agreed to, uses the decision up in the same step, and only
   * then starts the signer. The answer is not trusted: whoever calls verifies the signature.
   */
  sign: (request: SigningRequest, signal: AbortSignal) => Promise<Result<unknown>>;
  /** Voids the decision, closes the window and ends the signer. Does nothing for an unknown or finished request. */
  cancel: (requestId: string) => void;
};

/**
 * The only host in this package. A real signature stays off until the native side exists and the isolation of all three
 * systems is proven (W02, W06-W08).
 */
export const disabledSigningHost: SigningHost = {
  ask: async () => refuse("isolation_unverified"),
  sign: async () => refuse("isolation_unverified"),
  cancel: () => {},
};
