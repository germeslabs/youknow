import { COMMIT_NONCE_TAG, deployments, findDeployment } from "@youknow/shared";
import {
  type ErrorCode,
  formatReference,
  ok,
  parseReference,
  type Reference,
  referenceSchema,
  refuse,
} from "#/contracts/public";
import {
  canSubmit,
  type CheckedOrder,
  latestValidBefore,
  type OrderQuestion,
  type OrderValidator,
  submitBefore,
  type TransferAuthorization,
} from "#/contracts/service";
import { isSameHex, toLower } from "./hex";
import { hashOrder, parseTypedData } from "./typed-data";

/** The first release pays only here, whatever a list of deployments may hold later. */
const BASE_SEPOLIA = 84_532;

/** What `get_round` says about the entry, NOT checked. */
export type Listing = {
  round: string;
  entry: string;
  seller: string;
  commitHash: string;
  envelopeReady: boolean;
};
/** `listing` is optional only until `OrderQuestion` of W01 has it. Without it every order is refused. */
export type ListedQuestion = OrderQuestion & { listing?: Listing };

/** Why an order is refused. `field` is for tests and never holds a value: the agent gets only the code. */
export type Refusal = { code: ErrorCode; field: string };

export const orderValidator: OrderValidator = {
  check: (question: ListedQuestion) => {
    const outcome = inspectOrder(question);
    return "order" in outcome ? ok(outcome.order) : refuse(outcome.refusal.code);
  },
  isSameOrder: (one, other) =>
    one.orderId === other.orderId &&
    // The chain could have been reorganized: the same id, and another forecast behind it.
    formatReference(one.entry) === formatReference(other.entry) &&
    one.roundId === other.roundId &&
    one.seller === other.seller &&
    one.commitHash === other.commitHash &&
    one.deadlines.submitBefore === other.deadlines.submitBefore &&
    one.deadlines.validBefore === other.deadlines.validBefore &&
    // Covers the domain and every signed field.
    hashOrder(one) === hashOrder(other),
};

/**
 * Compares the answer of the market with the request, the owner's limits and our own reading of the chain. First come
 * the differences that nothing honest explains, then the reasons that an honest market can have.
 */
export function inspectOrder(
  question: ListedQuestion,
): { order: CheckedOrder } | { refusal: Refusal } {
  const { request, profile, listing, quote, policy, chain } = question;
  const { entry } = request;
  const { time } = chain.head;
  const no = (code: ErrorCode, field: string) => ({ refusal: { code, field } });

  const deployment = findDeployment(deployments, entry.chainId, entry.market);
  if (!deployment || deployment.chainId !== BASE_SEPOLIA) return no("not_found", "request.entry");
  const { market, usdc, chainId } = deployment;

  if (chain.head.chainId !== chainId) return no("chain_unavailable", "chain.head.chainId");
  if (!isSameHex(chain.market, market)) return no("order_mismatch", "chain.market");
  if (!isSameHex(chain.usdc, usdc)) return no("order_mismatch", "chain.usdc");
  if (chain.entry.entryId !== entry.id) return no("order_mismatch", "chain.entry.entryId");
  if (chain.round.roundId !== chain.entry.roundId)
    return no("order_mismatch", "chain.round.roundId");
  if (chain.isNonceUsed === undefined) return no("chain_unavailable", "chain.isNonceUsed");

  const buyer = toLower(profile.address);
  if (!isSameHex(chain.buyer, buyer)) return no("order_mismatch", "chain.buyer");
  if (profile.chainId !== chainId) return no("order_mismatch", "profile.chainId");
  if (!isSameProfile(policy.profile, profile.key)) return no("policy_unverified", "policy.profile");
  if (!isSameHex(policy.address, buyer)) return no("policy_unverified", "policy.address");
  if (policy.chainId !== chainId) return no("policy_unverified", "policy.chainId");
  if (!policy.payments.markets.some((allowed) => isSameHex(allowed, market)))
    return no("policy_denied", "policy.payments.markets");

  if (quote.orderId === "") return no("order_mismatch", "quote.orderId");
  if (!isSameReference(quote.entry, entry)) return no("order_mismatch", "quote.entry");
  // Only the market knows whether it has the forecast. The rest shows that its answer is about this very entry.
  if (!listing) return no("not_for_sale", "listing");
  if (!isSameReference(listing.entry, entry)) return no("order_mismatch", "listing.entry");
  if (!isSameReference(listing.round, { chainId, market, id: chain.round.roundId }))
    return no("order_mismatch", "listing.round");
  if (!isSameHex(listing.seller, chain.entry.seller)) return no("order_mismatch", "listing.seller");
  if (!isSameHex(listing.commitHash, chain.entry.commitHash))
    return no("order_mismatch", "listing.commitHash");
  const { price } = chain.entry;
  if (price <= 0n) return no("order_mismatch", "chain.entry.price");
  if (quote.price !== price) return no("order_mismatch", "quote.price");

  const parsed = parseTypedData(quote.typedData);
  if (!parsed.ok) return no("order_mismatch", parsed.field);
  const { domain, message } = parsed.value;
  if (domain.chainId !== chainId) return no("order_mismatch", "typedData.domain.chainId");
  if (domain.verifyingContract !== usdc)
    return no("order_mismatch", "typedData.domain.verifyingContract");
  if (message.from !== buyer) return no("order_mismatch", "typedData.message.from");
  if (message.to !== market) return no("order_mismatch", "typedData.message.to");
  if (message.value !== price) return no("order_mismatch", "typedData.message.value");
  if (message.validAfter !== 0n) return no("order_mismatch", "typedData.message.validAfter");
  // Such a nonce pays for an entry of a seller, never for a purchase.
  if (message.nonce.startsWith(COMMIT_NONCE_TAG))
    return no("order_mismatch", "typedData.message.nonce");
  // Otherwise the next answer would be about another payment.
  if (chain.nonce === undefined || !isSameHex(chain.nonce, message.nonce))
    return no("order_mismatch", "chain.nonce");
  if (chain.isNonceUsed) return no("order_mismatch", "chain.isNonceUsed");

  const { start } = chain.round;
  const { validBefore } = message;
  // Once the time is over, `validBefore` cannot satisfy the limit below either, and "too late" is the better answer.
  if (time >= start) return no("order_expired", "chain.round.start");
  if (validBefore > latestValidBefore(time, start))
    return no("order_mismatch", "typedData.message.validBefore");
  const deadlines = { submitBefore: submitBefore(start, validBefore), validBefore };
  if (quote.expiresAt !== deadlines.submitBefore) return no("order_mismatch", "quote.expiresAt");
  if (!canSubmit(time, deadlines)) return no("order_expired", "chain.head.time");

  if (price > request.maxPrice) return no("price_too_high", "request.maxPrice");
  if (price > profile.maxPrice) return no("price_too_high", "profile.maxPrice");
  if (price > policy.payments.maxValue) return no("price_too_high", "policy.payments.maxValue");

  if (chain.round.isVoided) return no("not_for_sale", "chain.round.isVoided");
  if (chain.hasBought) return no("already_bought", "chain.hasBought");
  if (!listing.envelopeReady) return no("not_for_sale", "listing.envelopeReady");
  if (chain.entry.copiesLeft <= 0n) return no("not_for_sale", "chain.entry.copiesLeft");
  // USDC asks the code of such an address and ignores its key, so our check of the signature would prove nothing.
  if (chain.buyerHasCode) return no("order_mismatch", "chain.buyerHasCode");
  if (chain.buyerBalance < price) return no("insufficient_balance", "chain.buyerBalance");

  const authorization: TransferAuthorization = {
    from: buyer,
    to: market,
    value: price,
    validAfter: 0n,
    validBefore,
    nonce: message.nonce,
  };
  // The only place that makes a `CheckedOrder`. Its mark exists only in the types, hence the cast.
  const order = Object.freeze({
    orderId: quote.orderId,
    entry: Object.freeze({ chainId, market, id: entry.id }),
    roundId: chain.round.roundId,
    seller: toLower(chain.entry.seller),
    commitHash: toLower(chain.entry.commitHash),
    usdc,
    authorization: Object.freeze(authorization),
    deadlines: Object.freeze(deadlines),
  }) as unknown as CheckedOrder;
  return { order };
}

function isSameReference(text: string, reference: Reference): boolean {
  return (
    referenceSchema.safeParse(text).success &&
    formatReference(parseReference(text)) === formatReference(reference)
  );
}

type ProfileKey = OrderQuestion["policy"]["profile"];

function isSameProfile(one: ProfileKey, other: ProfileKey): boolean {
  return (
    one.installationId === other.installationId &&
    one.profileId === other.profileId &&
    one.generation === other.generation
  );
}
