import type { Result } from "../public/errors";
import type { Reference } from "../public/values";

type Hex = `0x${string}`;

/**
 * What the market answered, NOT checked. `typedData` stays `unknown` until `OrderValidator` has parsed it. The advice of
 * the market in `check` and `summary` is not even passed on.
 */
export type Quote = {
  orderId: string;
  expiresAt: bigint;
  price: bigint;
  entry: string;
  typedData: unknown;
};

/** The row of the entry in `get_round`, NOT checked. Only the market knows whether it can deliver the forecast. */
export type Listing = {
  round: string;
  entry: string;
  seller: string;
  commitHash: string;
  envelopeReady: boolean;
};

export type PaymentReport = {
  state: "queued" | "sent" | "done" | "failed";
  entry: string | undefined;
  txHash: Hex | undefined;
};

export type Challenge = { message: string; expiresAt: bigint };

export type UncheckedForecast = {
  roundId: string;
  seller: string;
  probs: readonly number[];
  salt: string;
  commitHash: string;
};

/**
 * The calls of the market that only the desktop service may make. The address is fixed, redirects are refused, and no
 * request holds anything of Coinbase.
 */
export type MarketService = {
  /** Goes through the pages of `get_round` until it finds the entry. `not_found` when it is not there. */
  readListing: (
    request: { entry: Reference; round: Reference },
    signal: AbortSignal,
  ) => Promise<Result<Listing>>;
  prepareBuy: (
    request: { entry: Reference; buyer: Hex },
    signal: AbortSignal,
  ) => Promise<Result<{ state: "sign"; quote: Quote } | { state: "done" }>>;
  /**
   * The outcome is unknown when this fails: `pending_verification`, never "not paid". The same pair may be sent again,
   * another signature for the same order may not.
   */
  submitBuy: (
    payment: { orderId: string; signature: Hex },
    signal: AbortSignal,
  ) => Promise<Result<PaymentReport>>;
  challengeForecast: (
    request: { entry: Reference; buyer: Hex },
    signal: AbortSignal,
  ) => Promise<
    Result<{ state: "sign"; challenge: Challenge } | { state: "wait"; retryAfterSeconds: number }>
  >;
  openForecast: (
    request: { entry: Reference; buyer: Hex; expiresAt: bigint; signature: Hex },
    signal: AbortSignal,
  ) => Promise<Result<UncheckedForecast>>;
};
