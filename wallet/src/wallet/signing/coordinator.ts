import { openForecastMessage } from "@youknow/shared";
import { hashMessage } from "viem";
import { ok, type Reference, refuse, type Result } from "#/contracts/public";
import type {
  ApprovalRequest,
  BoundCaller,
  ChainReader,
  CheckedOpening,
  CheckedOrder,
  Clock,
  Listing,
  NativeHost,
  OrderQuestion,
  OrderValidator,
  PolicyScope,
  PolicyVerifier,
  Profile,
  ProfileKey,
  Quote,
  WalletProvider,
} from "#/contracts/service";
import { canSendOpening, checkPurchase } from "#/security/opening";
import { hashOrder, parseTypedData } from "#/security/typed-data";
import { checkScope, confirmScope, type PolicyQuestion } from "#/wallet/policies";
import { type Affected, type Attempt, createAttempts, type StartTimeout } from "./attempts";
import { paymentDeadline } from "./request";
import { readSignature } from "./signature";

type Hex = `0x${string}`;
export type ReadyProfile = Profile & { address: Hex };

export type PaymentRequest = {
  caller: BoundCaller;
  request: { entry: Reference; maxPrice: bigint };
  quote: Quote;
  /** What the market says about the delivery of the forecast. Read together with the quote. */
  listing: Listing;
};

/** `opening` comes from `checkOpening`. */
export type OpeningRequest = { caller: BoundCaller; opening: CheckedOpening };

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
  signOpening: (request: OpeningRequest, signal: AbortSignal) => Promise<Result<Hex>>;
  /** After a lock, a disconnect or a change of the profile or the policy. Ends open windows and running signers. */
  invalidate: (affected: Affected) => void;
};

/**
 * One decision of the owner gives at most one signature, for exactly the shown fields. The checks run before the question
 * and after the answer, because the owner may think for minutes. After the signature the chain and the profile are read
 * once more, so whoever gets a signature can send it at once.
 */
export function createSigningCoordinator({
  host,
  provider,
  policies,
  chain,
  validator,
  currentProfile,
  maySpend,
  clock,
  startTimeout = (milliseconds) => AbortSignal.timeout(milliseconds),
}: {
  host: Pick<NativeHost, "readiness" | "requestApproval" | "withdrawApprovals">;
  provider: Pick<WalletProvider, "signPayment" | "signOpening">;
  policies: PolicyVerifier;
  chain: Pick<ChainReader, "purchaseSnapshot">;
  validator: OrderValidator;
  /** The profile as it is now, or the reason why it cannot be used. */
  currentProfile: (key: ProfileKey) => Result<ReadyProfile>;
  /** Refuses payments for a while after an import, see W16. An opening is free and does not ask. */
  maySpend: (key: ProfileKey) => Promise<Result<void>>;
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
    // The window has to name who gets the forecast or spends the money.
    if (caller.client === null) return refuse("unbound");
    const readiness = await host.readiness(caller.connectionId);
    if (!readiness.ok) return readiness;
    return readiness.value.mode === "wallet" ? readProfile(caller) : refuse("isolation_unverified");
  }

  /** `readScope` is the only difference between the first check and the later ones. */
  async function checkPayment(
    { caller, request, quote, listing }: PaymentRequest,
    readScope: (profile: ReadyProfile) => Promise<Result<PolicyScope>>,
  ): Promise<Result<{ order: CheckedOrder; scope: PolicyScope }>> {
    const before = await findCaller(caller);
    if (!before.ok) return before;
    const permission = await maySpend(caller.profile);
    if (!permission.ok) return permission;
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
      listing,
      policy: scope.value,
      chain: snapshot.value,
    };
    const order = validator.check(question);
    return order.ok ? ok({ order: order.value, scope: scope.value }) : order;
  }

  /** Like `checkPayment`. The text itself was checked when the opening was made. */
  async function checkDisclosure(
    { caller, opening }: OpeningRequest,
    readScope: (profile: ReadyProfile) => Promise<Result<PolicyScope>>,
  ): Promise<Result<PolicyScope>> {
    const before = await findCaller(caller);
    if (!before.ok) return before;
    const { entry, buyer } = opening;
    const [scope, snapshot] = await Promise.all([
      readScope(before.value),
      chain.purchaseSnapshot({ entry, buyer }),
    ]);
    if (!scope.ok) return scope;
    if (!snapshot.ok) return snapshot;
    const profile = readProfile(caller);
    if (!profile.ok) return profile;
    const purchase = checkPurchase({
      entry,
      profile: profile.value,
      policy: scope.value,
      chain: snapshot.value,
    });
    if (!purchase.ok) return purchase;
    // The round had started when the opening was made, so this block is of another history.
    if (purchase.value.state === "wait") return refuse("chain_unavailable");
    if (!canSendOpening(snapshot.value.head.time, opening)) return refuse("consent_expired");
    return scope;
  }

  /** The signature, verified. A wrong one is a fault of the signer and must not get any further. */
  const sign = (
    { wait }: Attempt,
    askSigner: () => Promise<Result<Hex>>,
    expected: { digest: Hex; signer: Hex },
  ): Promise<Result<Hex>> =>
    wait(async () => {
      const answer = await askSigner();
      if (!answer.ok) return answer;
      const signature = await readSignature(answer.value, expected);
      return signature ? ok(signature) : refuse("provider_unavailable");
    });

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
        const describe = (
          order: CheckedOrder,
          { revision }: PolicyScope,
        ): ApprovalRequest<"pay"> => ({
          requestId: attempt.requestId,
          caller,
          policyRevision: revision,
          deadline,
          action: { kind: "pay", order },
        });
        const consent = await attempt.wait(() =>
          host.requestApproval(describe(agreed, scope), attempt.signal),
        );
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

        // Built again from the second check, not copied: the native host compares it with what was shown.
        const signature = await sign(
          attempt,
          () => provider.signPayment(describe(order, again.value.scope), attempt.signal),
          {
            digest: hashOrder(order),
            signer: order.authorization.from,
          },
        );
        if (!signature.ok) return signature;

        // The policy has done its work: it limits what is signed, not what is sent.
        const last = await attempt.wait(() =>
          checkPayment(payment, async () => ok(again.value.scope)),
        );
        if (!last.ok) return last;
        if (!validator.isSameOrder(order, last.value.order)) return refuse("order_mismatch");
        return ok(Object.freeze({ order, signature: signature.value }));
      });
    },

    signOpening: async (request, signal) => {
      if (signal.aborted) return refuse("cancelled");
      const { caller, opening } = request;
      const { entry, buyer, expiresAt } = opening;
      const question: PolicyQuestion = {
        kind: "open",
        address: buyer,
        chainId: entry.chainId,
        market: entry.market,
      };
      const first = await checkDisclosure(request, ({ key, address }) =>
        policies.resolve(key, address, signal),
      );
      if (!first.ok) return first;
      const scope = first.value;
      const allowed = checkScope(scope, question);
      if (!allowed.ok) return allowed;

      return attempts.run({ caller, deadline: expiresAt, signal }, async (attempt) => {
        const describe = ({ revision }: PolicyScope): ApprovalRequest<"open"> => ({
          requestId: attempt.requestId,
          caller,
          policyRevision: revision,
          deadline: expiresAt,
          action: { kind: "open", opening },
        });
        const consent = await attempt.wait(() =>
          host.requestApproval(describe(scope), attempt.signal),
        );
        if (!consent.ok) return consent;
        const again = await attempt.wait(() =>
          checkDisclosure(request, () => confirmScope(policies, scope, question, attempt.signal)),
        );
        if (!again.ok) return again;

        // From the fields, like the native host, which gets no text.
        const message = openForecastMessage({
          chainId: entry.chainId,
          market: entry.market,
          entryId: entry.id,
          buyer,
          expiresAt: Number(expiresAt),
        });
        const signature = await sign(
          attempt,
          () => provider.signOpening(describe(again.value), attempt.signal),
          {
            digest: hashMessage(message),
            signer: buyer,
          },
        );
        if (!signature.ok) return signature;
        const last = await attempt.wait(() => checkDisclosure(request, async () => again));
        return last.ok ? signature : last;
      });
    },

    invalidate: attempts.stop,
  };
}
