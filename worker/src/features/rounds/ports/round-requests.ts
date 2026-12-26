/** A round that a person asked for. */
export type RoundRequest = {
  id: string;
  chainId: number;
  /** In lowercase. */
  market: string;
  /** A name from the round templates in `shared/`. */
  template: string;
  /** Seconds since 1970. */
  start: bigint;
};

export type RequestResult =
  | { state: "done"; roundId: bigint }
  /** Final: a request is never moved to a later time. */
  | { state: "failed"; reason: string };

export type RoundRequests = {
  add: (request: RoundRequest, now: number) => void;
  /** The oldest first. */
  queued: () => RoundRequest[];
  finish: (id: string, result: RequestResult) => void;
  /** Nothing while the request is queued. */
  resultOf: (id: string) => RequestResult | undefined;
};
