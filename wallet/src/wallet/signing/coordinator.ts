import { openForecastMessage } from "@youknow/shared";
import { hashMessage } from "viem";
import { ok, type Reference, refuse, type Result } from "#/contracts/public";
import type {
  BoundCaller,
  ChainReader,
  CheckedOpening,
  CheckedOrder,
  Clock,
  OrderQuestion,
  OrderValidator,
  PlatformGuard,
  PolicyScope,
  PolicyVerifier,
  Profile,
  ProfileKey,
  Quote,
} from "#/contracts/service";
import { hashOrder, parseTypedData } from "#/security/typed-data";
import { checkScope, confirmScope, type PolicyQuestion } from "#/wallet/policies";
import { type Affected, type Attempt, createAttempts, type StartTimeout } from "./attempts";
import type { SigningHost, SigningRequest } from "./host";
import { paymentDeadline, toOpenAction, toPayAction } from "./request";
import { readSignature } from "./signature";

type Hex = `0x${string}`;
export type ReadyProfile = Profile & { address: Hex };

export type PaymentRequest = {
  caller: BoundCaller;
  request: { entry: Reference; maxPrice: bigint };
  quote: Quote;
};

/** A checked order that the owner has not seen yet. Good for one question to the owner. */
export type PreparedPayment = Readonly<{ order: CheckedOrder }>;
/** Lives in memory only: never logged, stored or shown to the agent. */
export type SignedPayment = Readonly<{ order: CheckedOrder; signature: Hex }>;

export type SigningCoordinator = {
  /** All checks before the owner is asked. The journal records the order between this step and the next one. */
  preparePayment: (
    payment: PaymentRequest,
    signal: AbortSignal,
  ) => Promise<Result<PreparedPayment>>;
  /**
   * Asks the owner, checks everything again and signs. Any refusal means that no signature exists for the caller.
   * It sends nothing: the purchase saves `submitted` first and looks at the submission deadline once more.
   */
  signPayment: (prepared: PreparedPayment, signal: AbortSignal) => Promise<Result<SignedPayment>>;
  /** The same for the text that shows a forecast to the agent. Free, and never covered by a consent to pay. */
  signOpening: (
    request: { caller: BoundCaller; opening: CheckedOpening },
    signal: AbortSignal,
  ) => Promise<Result<Hex>>;
  /** After a lock, a disconnect or a change of the profile or the policy. Ends open windows and running signers. */
  invalidate: (affected: Affected) => void;
};

/**
 * One decision of the owner gives at most one signature, for exactly the shown fields. The checks run before the question
 * and again after the answer, because the owner may think for minutes.
 */
export function createSigningCoordinator({
  host,
  guard,
  policies,
  chain,
  validator,
  currentProfile,
  clock,
  startTimeout = (milliseconds) => AbortSignal.timeout(milliseconds),
}: {
  host: SigningHost;
  guard: Pick<PlatformGuard, "readiness">;
  policies: PolicyVerifier;
  chain: Pick<ChainReader, "purchaseSnapshot">;
  validator: OrderValidator;
  /** The profile as it is now, or the reason why it cannot be used. */
  currentProfile: (key: ProfileKey) => Result<ReadyProfile>;
  clock: Clock;
  startTimeout?: StartTimeout;
}): SigningCoordinator {
  const attempts = createAttempts({ host, clock, startTimeout });
  /** Objects made here and not used yet, so that a repeated or a made-up one cannot lead to a second signature. */
  const unused = new WeakMap<PreparedPayment, { payment: PaymentRequest; scope: PolicyScope }>();

  function readProfile({ profile: wanted }: BoundCaller): Result<ReadyProfile> {
    const profile = currentProfile(wanted);
    if (!profile.ok) return profile;
    const { key, state } = profile.value;
    const isSame =
      key.installationId === wanted.installationId &&
      key.profileId === wanted.profileId &&
      key.generation === wanted.generation;
    return isSame && state === "ready" ? profile : refuse("cancelled");
  }

  async function findCaller(caller: BoundCaller): Promise<Result<ReadyProfile>> {
    const readiness = await guard.readiness(caller);
    return readiness.mode === "wallet" ? readProfile(caller) : refuse("isolation_unverified");
  }

  /** `readScope` is the only difference between the first check and the later ones. */
  async function checkPayment(
    { caller, request, quote }: PaymentRequest,
    readScope: (profile: ReadyProfile) => Promise<Result<PolicyScope>>,
  ): Promise<Result<{ order: CheckedOrder; scope: PolicyScope }>> {
    const before = await findCaller(caller);
    if (!before.ok) return before;
    // The nonce is only a question to the chain here. The validator reads the whole quote.
    const typedData = parseTypedData(quote.typedData);
    if (!typedData.ok) return refuse("order_mismatch");
    const { nonce } = typedData.value.message;
    const [scope, snapshot] = await Promise.all([
      readScope(before.value),
      chain.purchaseSnapshot({ entry: request.entry, buyer: before.value.address, nonce }),
    ]);
    if (!scope.ok) return scope;
    if (!snapshot.ok) return snapshot;
    // Read once more: a new limit or a disconnect during the reads above counts.
    const profile = readProfile(caller);
    if (!profile.ok) return profile;
    const question: OrderQuestion = {
      request,
      profile: profile.value,
      quote,
      policy: scope.value,
      chain: snapshot.value,
    };
    const order = validator.check(question);
    return order.ok ? ok({ order: order.value, scope: scope.value }) : order;
  }

  async function checkOpening(
    caller: BoundCaller,
    readScope: (profile: ReadyProfile) => Promise<Result<PolicyScope>>,
  ): Promise<Result<PolicyScope>> {
    const before = await findCaller(caller);
    if (!before.ok) return before;
    const scope = await readScope(before.value);
    if (!scope.ok) return scope;
    const after = readProfile(caller);
    return after.ok ? scope : after;
  }

  /** The signature, verified. A wrong one is a fault of the signer and must not get any further. */
  async function sign(
    { signal, wait }: Attempt,
    request: SigningRequest,
    expected: { digest: Hex; signer: Hex },
  ): Promise<Result<Hex>> {
    return wait(async () => {
      const answer = await host.sign(request, signal);
      if (!answer.ok) return answer;
      const signature = await readSignature(answer.value, expected);
      return signature ? ok(signature) : refuse("provider_unavailable");
    });
  }

  return {
    preparePayment: async (payment, signal) => {
      if (signal.aborted) return refuse("cancelled");
      // Copied, because the later checks have to be about the same request and quote.
      const copy = structuredClone(payment);
      const checked = await checkPayment(copy, ({ key, address }) =>
        policies.resolve(key, address, signal),
      );
      if (signal.aborted) return refuse("cancelled");
      if (!checked.ok) return checked;
      const { order, scope } = checked.value;
      const prepared = Object.freeze({ order });
      unused.set(prepared, { payment: copy, scope });
      return ok(prepared);
    },

    signPayment: async (prepared, signal) => {
      const known = unused.get(prepared);
      if (!known) return refuse("operation_in_progress");
      unused.delete(prepared);
      const { payment, scope } = known;
      const { caller } = payment;
      const agreed = prepared.order;
      const deadline = paymentDeadline(agreed);

      return attempts.run({ caller, deadline, signal }, async (attempt) => {
        const describe = (order: CheckedOrder, { revision }: PolicyScope): SigningRequest => ({
          requestId: attempt.requestId,
          caller,
          policyRevision: revision,
          deadline: Number(deadline),
          action: toPayAction(order),
        });
        const consent = await attempt.wait(() => host.ask(describe(agreed, scope), attempt.signal));
        if (!consent.ok) return consent;

        const { entry, authorization } = agreed;
        const question: PolicyQuestion = {
          kind: "pay",
          address: authorization.from,
          chainId: entry.chainId,
          market: entry.market,
          value: authorization.value,
        };
        const again = await attempt.wait(() =>
          checkPayment(payment, () => confirmScope(policies, scope, question, attempt.signal)),
        );
        if (!again.ok) return again;
        const { order } = again.value;
        if (!validator.isSameOrder(agreed, order)) return refuse("order_mismatch");

        // Built again from the second check, not copied: the native side compares it with what was shown.
        const signature = await sign(attempt, describe(order, again.value.scope), {
          digest: hashOrder(order),
          signer: order.authorization.from,
        });
        return signature.ok ? ok(Object.freeze({ order, signature: signature.value })) : signature;
      });
    },

    signOpening: async ({ caller, opening }, signal) => {
      if (signal.aborted) return refuse("cancelled");
      const { entry, buyer, expiresAt } = opening;
      const question: PolicyQuestion = {
        kind: "open",
        address: buyer,
        chainId: entry.chainId,
        market: entry.market,
      };
      const first = await checkOpening(caller, ({ key, address }) =>
        policies.resolve(key, address, signal),
      );
      if (!first.ok) return first;
      const scope = first.value;
      const allowed = checkScope(scope, question);
      if (!allowed.ok) return allowed;

      return attempts.run({ caller, deadline: expiresAt, signal }, async (attempt) => {
        const describe = ({ revision }: PolicyScope): SigningRequest => ({
          requestId: attempt.requestId,
          caller,
          policyRevision: revision,
          deadline: Number(expiresAt),
          action: toOpenAction(opening),
        });
        const consent = await attempt.wait(() => host.ask(describe(scope), attempt.signal));
        if (!consent.ok) return consent;
        const again = await attempt.wait(() =>
          checkOpening(caller, () => confirmScope(policies, scope, question, attempt.signal)),
        );
        if (!again.ok) return again;

        // From the fields, like the native side: `opening.message` could have come from the market.
        const message = openForecastMessage({
          chainId: entry.chainId,
          market: entry.market,
          entryId: entry.id,
          buyer,
          expiresAt: Number(expiresAt),
        });
        return sign(attempt, describe(again.value), {
          digest: hashMessage(message),
          signer: buyer,
        });
      });
    },

    invalidate: attempts.stop,
  };
}
