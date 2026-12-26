import {
  type Deployments,
  deployments,
  findDeployment,
  findFeed,
  hashForecast,
  isUnsure,
  MAX_ASSETS,
  MAX_PROBABILITY,
  MIN_PROBABILITY,
  openForecastMessage,
} from "@youknow/shared";
import { z } from "zod";
import {
  addressSchema,
  type ErrorCode,
  formatReference,
  hash32Schema,
  ok,
  type Reference,
  refuse,
  type Result,
  type ToolOutput,
} from "#/contracts/public";
import type {
  Challenge,
  CheckedOpening,
  PolicyScope,
  Profile,
  PurchaseSnapshot,
  UncheckedForecast,
} from "#/contracts/service";

type Hex = `0x${string}`;

/** The first release signs only here, whatever a list of deployments may hold later. */
const BASE_SEPOLIA = 84_532;
/** The market gives a new message this many seconds, see `get-forecast.ts` of the site. */
const ISSUED_SECONDS = 240n;
/** And it refuses a signature that is good for longer than this, see `open-forecast.ts`. */
const ACCEPTED_SECONDS = 300n;

type Answer<State extends "wait" | "open"> = Extract<ToolOutput<"open_forecast">, { state: State }>;

export type OpeningQuestion = {
  entry: Reference;
  profile: Profile & { address: Hex };
  policy: PolicyScope;
  /** Read after the answer of the market that is being checked. An older block makes an honest answer look wrong. */
  chain: PurchaseSnapshot;
};

/** Why an opening is refused. `field` is for tests and never holds a value: the agent gets only the code. */
export type OpeningRefusal = { code: ErrorCode; field: string };
type Inspected<Value> = { value: Value } | { refusal: OpeningRefusal };

const no = (code: ErrorCode, field: string) => ({ refusal: { code, field } });
const toLower = (text: string) => text.toLowerCase() as Hex;
const isSameHex = (one: string, other: string) => toLower(one) === toLower(other);
const toResult = <Value>(outcome: Inspected<Value>): Result<Value> =>
  "value" in outcome ? ok(outcome.value) : refuse(outcome.refusal.code);

/**
 * Whether this wallet may open the forecast now, by our own reading of the chain. A `wait` needs no consent and no
 * signature. `known` is every deployment, also an old one that takes no payments any more.
 */
export const checkPurchase = (question: OpeningQuestion, known: Deployments = deployments) =>
  toResult(inspectPurchase(question, known));

export function inspectPurchase(
  { entry, profile, policy, chain }: OpeningQuestion,
  known: Deployments = deployments,
): Inspected<Answer<"wait"> | { state: "ready" }> {
  const deployment = findDeployment(known, entry.chainId, entry.market);
  if (!deployment || deployment.chainId !== BASE_SEPOLIA) return no("not_found", "entry");
  const { chainId, market } = deployment;

  // The snapshot must be about this question. Anything else is a mistake of the caller or of the node.
  const { head, round } = chain;
  if (head.chainId !== chainId) return no("chain_unavailable", "chain.head.chainId");
  if (!isSameHex(chain.market, market)) return no("chain_unavailable", "chain.market");
  if (chain.entry.entryId !== entry.id) return no("chain_unavailable", "chain.entry.entryId");
  if (chain.entry.roundId !== round.roundId) return no("chain_unavailable", "chain.round.roundId");
  if (!isSameHex(chain.buyer, profile.address)) return no("chain_unavailable", "chain.buyer");

  if (profile.chainId !== chainId) return no("policy_unverified", "profile.chainId");
  if (!isSameProfile(policy.profile, profile.key)) return no("policy_unverified", "policy.profile");
  if (!isSameHex(policy.address, profile.address)) return no("policy_unverified", "policy.address");
  if (policy.chainId !== chainId) return no("policy_unverified", "policy.chainId");
  if (!policy.openings.markets.some((allowed) => isSameHex(allowed, market)))
    return no("policy_denied", "policy.openings.markets");

  // True for a refunded purchase too: the buyer has paid for the forecast in both cases.
  if (!chain.hasBought) return no("not_bought", "chain.hasBought");
  if (head.time < round.start)
    return {
      value: {
        state: "wait",
        entry: formatReference(entry),
        opensAt: Number(round.start),
        retryAfterSeconds: Number(round.start - head.time),
      },
    };
  return { value: { state: "ready" } };
}

/**
 * Compares the text that the market wants signed with our own, byte for byte. The result holds our text. Call it for a
 * new message only: later, `canSendOpening` says whether the signature still arrives in time.
 */
export const checkOpening = (
  question: OpeningQuestion,
  challenge: Challenge,
  known: Deployments = deployments,
) => toResult(inspectOpening(question, challenge, known));

export function inspectOpening(
  question: OpeningQuestion,
  challenge: Challenge,
  known: Deployments = deployments,
): Inspected<Answer<"wait"> | { state: "sign"; opening: CheckedOpening }> {
  const purchase = inspectPurchase(question, known);
  if ("refusal" in purchase) return purchase;
  if (purchase.value.state === "wait") return { value: purchase.value };

  const { entry, profile, chain } = question;
  const { expiresAt } = challenge;
  // The next message can be good, so this is not a mismatch.
  const { time } = chain.head;
  if (expiresAt <= time || expiresAt > time + ISSUED_SECONDS)
    return no("market_unavailable", "challenge.expiresAt");

  const buyer = toLower(profile.address);
  const market = toLower(entry.market);
  const message = openForecastMessage({
    chainId: entry.chainId,
    market,
    entryId: entry.id,
    buyer,
    expiresAt: Number(expiresAt),
  });
  if (challenge.message !== message) return no("order_mismatch", "challenge.message");

  // The only place that makes a `CheckedOpening`. Its mark exists only in the types, hence the cast.
  const opening = Object.freeze({
    entry: Object.freeze({ chainId: entry.chainId, market, id: entry.id }),
    buyer,
    message,
    expiresAt,
  }) as unknown as CheckedOpening;
  return { value: { state: "sign", opening } };
}

/** Ask with a new block after the consent and again right before the signature leaves. */
export const canSendOpening = (now: bigint, { expiresAt }: Pick<CheckedOpening, "expiresAt">) =>
  now < expiresAt && expiresAt <= now + ACCEPTED_SECONDS;

/** Strict: an extra field could be something that the owner has not agreed to show. */
const forecastSchema = z.strictObject({
  roundId: z.string(),
  seller: addressSchema,
  // The contract hashes any uint16, and clips only for the score.
  probs: z.array(z.int().min(0).max(65_535)).min(1).max(MAX_ASSETS),
  salt: hash32Schema,
  commitHash: hash32Schema,
});

/**
 * Proves that the answer is the forecast that the seller committed on the chain, and builds what the model sees from the
 * proven fields. The salt, the raw values and the text of the market end here.
 */
export const verifyForecast = (
  question: OpeningQuestion,
  answer: UncheckedForecast,
  known: Deployments = deployments,
) => toResult(inspectForecast(question, answer, known));

export function inspectForecast(
  question: OpeningQuestion,
  answer: UncheckedForecast,
  known: Deployments = deployments,
): Inspected<Answer<"open">> {
  const purchase = inspectPurchase(question, known);
  if ("refusal" in purchase) return purchase;
  // The block before had started the round and this one has not: the chain has changed under us.
  if (purchase.value.state === "wait") return no("chain_unavailable", "chain.round.start");

  const { round, entry } = question.chain;
  const parsed = forecastSchema.safeParse(answer);
  if (!parsed.success)
    return no("forecast_mismatch", ["answer", ...(parsed.error.issues[0]?.path ?? [])].join("."));
  const { roundId, seller, probs, salt, commitHash } = parsed.data;
  if (roundId !== String(round.roundId)) return no("forecast_mismatch", "answer.roundId");
  if (!isSameHex(seller, entry.seller)) return no("forecast_mismatch", "answer.seller");
  if (!isSameHex(commitHash, entry.commitHash)) return no("forecast_mismatch", "answer.commitHash");
  if (probs.length !== round.assets.length) return no("forecast_mismatch", "answer.probs");
  // The values as the seller sent them, before anything is clipped, and the round and the seller of the chain.
  const proven = hashForecast({
    roundId: round.roundId,
    seller: toLower(entry.seller),
    probs,
    salt: toLower(salt),
  });
  if (!isSameHex(proven, entry.commitHash)) return no("forecast_mismatch", "answer.proof");

  const { chainId, market } = question.entry;
  return {
    value: {
      state: "open",
      entry: formatReference(question.entry),
      round: formatReference({ chainId, market, id: round.roundId }),
      seller: toLower(entry.seller),
      // The hash covers the order of the values, and the round on the chain says which asset each one is for.
      forecast: round.assets.map((feedId, index) => describeAsset(feedId, probs[index] ?? 0)),
    },
  };
}

/** The same rules as on the market: clipped like in the contract, and a name only for a feed that we know. */
function describeAsset(feedId: Hex, stated: number) {
  const probability = Math.min(Math.max(stated, MIN_PROBABILITY), MAX_PROBABILITY);
  return {
    asset: findFeed(feedId)?.symbol ?? toLower(feedId),
    probability,
    isUnsure: isUnsure(probability),
  };
}

type ProfileKey = PolicyScope["profile"];

function isSameProfile(one: ProfileKey, other: ProfileKey): boolean {
  return (
    one.installationId === other.installationId &&
    one.profileId === other.profileId &&
    one.generation === other.generation
  );
}
