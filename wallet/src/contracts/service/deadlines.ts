/**
 * A signed purchase has two deadlines, and mixing them up costs money. After the first one the market refuses a new
 * payment. Until the second one a payment that was already handed over can still be charged.
 * The numbers are those of `app/src/features/payments/domain/order.ts`.
 */
const SECONDS_BEFORE_START = 30n;
const MAX_SIGNATURE_SECONDS = 300n;
const SIGNATURE_MARGIN_SECONDS = 5n;

const smaller = (one: bigint, other: bigint) => (one < other ? one : other);

/** The latest `validBefore` that may be signed at the block time `now` for a round that begins at `start`. */
export const latestValidBefore = (now: bigint, start: bigint) =>
  smaller(now + MAX_SIGNATURE_SECONDS, start - SIGNATURE_MARGIN_SECONDS);

/** The latest moment of a first submission. */
export const submitBefore = (start: bigint, validBefore: bigint) =>
  smaller(start - SECONDS_BEFORE_START, validBefore);

export type Deadlines = { submitBefore: bigint; validBefore: bigint };

/** USDC accepts an authorization only while the block time is below `validBefore`. The market still accepts at `submitBefore`. */
export const canSubmit = (now: bigint, limits: Deadlines) =>
  now <= limits.submitBefore && now < limits.validBefore;
export const canStillCharge = (now: bigint, limits: Deadlines) => now < limits.validBefore;
