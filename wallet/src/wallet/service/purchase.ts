import {
  canMovePurchase,
  type ErrorCode,
  formatReference,
  type MarketClient,
  mayHaveCharged,
  ok,
  parseReference,
  type ProfileState,
  type PurchaseState,
  type Reference,
  refuse,
  type Result,
  type ToolOutput,
} from "#/contracts/public";
import {
  type BoundCaller,
  canSubmit,
  type ChainReader,
  type CheckedOrder,
  type Clock,
  type Listing,
  type MarketService,
  type NativeHost,
  type Operation,
  type Profile,
  type ProfileKey,
  type Quote,
  type WalletService,
} from "#/contracts/service";
import type { Journal } from "#/wallet/storage";

type Hex = `0x${string}`;
type Prepared = Readonly<{ order: CheckedOrder }>;
type Signed = Readonly<{ order: CheckedOrder; signature: Hex }>;
type MoveFacts = Parameters<Journal["advance"]>[3];

/** The part of the signing coordinator (`#/wallet/signing`, W12) that a purchase uses. */
export type PaymentSigner = {
  /** All checks. The owner has not been asked yet. */
  preparePayment: (
    payment: {
      caller: BoundCaller;
      request: { entry: Reference; maxPrice: bigint };
      quote: Quote;
      listing: Listing;
    },
    signal: AbortSignal,
  ) => Promise<Result<Prepared>>;
  /** Consent, second check, signature. A refusal means that nobody outside has a signature. */
  signPayment: (prepared: Prepared, signal: AbortSignal) => Promise<Result<Signed>>;
};

export type PurchaseDependencies = {
  rules: Pick<MarketClient, "get_rules">;
  market: Pick<MarketService, "readListing" | "prepareBuy" | "submitBuy">;
  chain: Pick<ChainReader, "purchaseSnapshot" | "paymentEvidence">;
  signer: PaymentSigner;
  /** Opened and used by this service alone. */
  journal: Journal;
  host: Pick<NativeHost, "readiness">;
  /** The profile as it is now, or the reason why it cannot be used. */
  currentProfile: (key: ProfileKey) => Result<Profile & { address: Hex }>;
  clock: Clock;
  /** Resolves early when the signal fires. */
  wait: (seconds: number, signal: AbortSignal) => Promise<void>;
};

export type Purchases = Pick<WalletService, "buy_forecast" | "get_purchase_status"> & {
  /** After a start of the service, before any call of an agent. */
  resume: () => Promise<Result<void>>;
  /** Ends purchases of which nothing was sent, after a lock, a disconnect or a change of the profile. */
  stop: (affected: { profileId: string } | "all") => void;
  /** Resolves when nothing runs in the background. */
  idle: () => Promise<void>;
  /** Stops everything, also the polling. The journal knows what is still open. */
  close: () => Promise<void>;
};

/** After `validBefore` the money can no longer move. The market gets this long to report what it did before. */
const LAST_REPORT_SECONDS = 60n;
/** Waits between two calls to the market, or two attempts to save an end, in seconds. */
const RESEND_AFTER = [1, 2, 4, 8];
const LONGEST_RESEND_WAIT = 10;
/** A safe block can be some minutes behind. After these reads only a new question of the agent looks again. */
const SETTLE_AFTER = [5, 5, 10, 20, 40, 60, 60, 60, 120, 120, 300, 300];

const refusalOfProfile: Partial<Record<ProfileState, ErrorCode>> = {
  blocked: "isolation_unverified",
  disabled: "wallet_disabled",
  delete_pending: "delete_pending",
};

/** Ends that somebody has chosen, and not a check. */
const ownerStops: readonly ErrorCode[] = ["consent_declined", "consent_expired", "cancelled"];

/**
 * Buys one copy. The journal decides whether a payment may start, so a repeated call, a second agent or a restart never
 * leads to a second signature. The signature lives only in the memory of `purchase`, and what became of the money is
 * decided by the chain alone.
 */
export function createPurchases({
  rules,
  market,
  chain,
  signer,
  journal,
  host,
  currentProfile,
  clock,
  wait,
}: PurchaseDependencies): Purchases {
  const closed = new AbortController();
  const running = new Map<string, { profileId: string; controller: AbortController }>();
  const settling = new Map<string, Promise<void>>();
  const background = new Set<Promise<void>>();

  function startInBackground(work: () => Promise<void>): void {
    // Whatever failed, the journal has the last state that was reached.
    const task = work()
      .catch(() => {})
      .finally(() => background.delete(task));
    background.add(task);
  }

  async function findBuyer(caller: BoundCaller): Promise<Result<Profile & { address: Hex }>> {
    const profile = currentProfile(caller.profile);
    if (!profile.ok) return profile;
    const { key, state } = profile.value;
    if (key.generation !== caller.profile.generation) return refuse("unbound");
    if (state !== "ready") return refuse(refusalOfProfile[state] ?? "wallet_not_configured");
    // An unproven client may only ask for the state.
    if (caller.client === null) return refuse("unbound");
    const readiness = await host.readiness(caller.connectionId);
    if (!readiness.ok) return readiness;
    return readiness.value.mode === "wallet" ? profile : refuse("isolation_unverified");
  }

  async function purchase(
    { operationId, entry, buyer }: Operation,
    caller: BoundCaller,
    maxPrice: bigint,
    signal: AbortSignal,
  ): Promise<void> {
    let state: PurchaseState = "reserved";
    let isAsked = false;
    const move = async (to: PurchaseState, facts?: MoveFacts) => {
      const moved = await journal.advance(operationId, state, to, facts);
      if (moved.ok) state = to;
      return moved;
    };

    const obtainSignature = async (): Promise<Result<Signed & { operation: Operation }>> => {
      const prepared = await prepare({ entry, buyer }, caller, maxPrice, signal);
      if (!prepared.ok) return prepared;
      const { payment, opensAt } = prepared.value;
      const { orderId, authorization, seller, commitHash, deadlines } = payment.order;
      const { nonce, value } = authorization;
      const facts = { orderId, nonce, value, seller, commitHash, deadlines };
      const checked = await journal.recordChecked(operationId, facts);
      if (!checked.ok) return checked;
      state = "checked";
      const asked = await move("awaiting_consent", { opensAt });
      if (!asked.ok) return asked;
      isAsked = true;
      const signed = await signer.signPayment(payment, signal);
      if (!signed.ok) return signed;
      if (signal.aborted) return refuse("cancelled");
      // The last look at the submission deadline. From here on money may move.
      const submitted = await move("submitted");
      return submitted.ok ? ok({ ...signed.value, operation: submitted.value }) : submitted;
    };

    const signed = await obtainSignature().catch(() => refuse("internal"));
    if (!signed.ok) {
      const reason = signed.error.code;
      // Another attempt for this very order may still be running, so the entry stays reserved.
      if (reason === "operation_in_progress" && isAsked) return;
      const end = ownerStops.includes(reason) ? "cancelled" : "refused";
      // Unsaved, the agent would go on waiting for the owner, and the entry would stay reserved until a restart.
      for (const seconds of [0, ...RESEND_AFTER]) {
        if (seconds > 0) await wait(seconds, closed.signal);
        if (closed.signal.aborted) return;
        const ended = await move(end, { reason });
        if (ended.ok || ended.error.code !== "storage_unavailable") return;
      }
      return;
    }
    await deliver(signed.value, async (to, txHash) => {
      if (canMovePurchase(state, to)) await move(to, txHash && { txHash });
    });
    await settleUntilKnown(signed.value.operation);
  }

  /** Everything that can refuse the purchase before the owner is asked. */
  async function prepare(
    question: { entry: Reference; buyer: Hex },
    caller: BoundCaller,
    maxPrice: bigint,
    signal: AbortSignal,
  ): Promise<Result<{ payment: Prepared; opensAt: bigint }>> {
    const { entry } = question;
    const known = await rules.get_rules({}, signal);
    if (!known.ok) return known;
    const snapshot = await chain.purchaseSnapshot(question);
    if (!snapshot.ok) return snapshot;
    if (snapshot.value.hasBought) return refuse("already_bought");
    const { roundId, start: opensAt } = snapshot.value.round;
    const [listing, answer] = await Promise.all([
      market.readListing({ entry, round: { ...entry, id: roundId } }, signal),
      market.prepareBuy(question, signal),
    ]);
    if (!answer.ok) return answer;
    if (answer.value.state === "done") {
      // Only the chain can confirm it. The purchase may be newer than the block above.
      const again = await chain.purchaseSnapshot(question);
      if (!again.ok) return again;
      return refuse(again.value.hasBought ? "already_bought" : "market_unavailable");
    }
    if (!listing.ok) return listing;
    const payment = await signer.preparePayment(
      {
        caller,
        request: { entry, maxPrice },
        quote: answer.value.quote,
        listing: listing.value,
      },
      signal,
    );
    if (!payment.ok) return payment;
    if (payment.value.order.roundId !== roundId) return refuse("order_mismatch");
    return ok({ payment: payment.value, opensAt });
  }

  /** Sends one order and signature, and the same pair again, until the market has a result or it no longer matters. */
  async function deliver(
    { order, signature }: Signed,
    report: (state: PurchaseState, txHash?: Hex) => Promise<void>,
  ): Promise<void> {
    const { orderId, entry, deadlines } = order;
    let isAccepted = false;
    for (let attempt = 0; !closed.signal.aborted; attempt++) {
      const now = clock.now();
      // Until the market has answered once, a repeat can be the first delivery.
      const isInTime = isAccepted
        ? now < deadlines.validBefore + LAST_REPORT_SECONDS
        : canSubmit(now, deadlines);
      if (!isInTime) break;
      const answer = await market
        .submitBuy({ orderId, signature }, closed.signal)
        .catch(() => refuse("pending_verification"));
      if (answer.ok) {
        const { state, entry: bought, txHash } = answer.value;
        isAccepted = true;
        const isOther = bought !== undefined && bought.toLowerCase() !== formatReference(entry);
        // None of them is a proof. The chain shows it, and a failure does not make the signature invalid.
        if (state === "done" || state === "failed" || isOther) {
          return report("pending_verification", txHash);
        }
        await report(state, txHash);
      }
      await wait(RESEND_AFTER[attempt] ?? LONGEST_RESEND_WAIT, closed.signal);
    }
    await report("pending_verification");
  }

  /** One look at the chain. True when another look is of no use. */
  async function settleOnce({ operationId, entry, buyer, payment }: Operation): Promise<boolean> {
    if (!payment) return true;
    for (const block of ["latest", "safe"] as const) {
      const question = { entry, buyer, nonce: payment.nonce };
      const evidence = await chain.paymentEvidence(question, block);
      if (!evidence.ok) return false;
      const settled = await journal.settle(operationId, evidence.value);
      if (!settled.ok) return settled.error.code !== "storage_unavailable";
      if (settled.value.settlement.state !== "pending_verification") return true;
    }
    return false;
  }

  /** One series of reads for each operation, whoever asks. */
  function settleUntilKnown(operation: Operation): Promise<void> {
    const { operationId } = operation;
    const known = settling.get(operationId);
    if (known) return known;
    const work = (async () => {
      for (const seconds of [0, ...SETTLE_AFTER]) {
        if (seconds > 0) await wait(seconds, closed.signal);
        if (closed.signal.aborted || (await settleOnce(operation))) return;
      }
    })().finally(() => settling.delete(operationId));
    settling.set(operationId, work);
    return work;
  }

  return {
    buy_forecast: async (caller, input, signal) => {
      if (signal.aborted || closed.signal.aborted) return refuse("cancelled");
      const entry = parseReference(input.entry);
      const maxPrice = BigInt(input.maxPrice);
      const profile = await findBuyer(caller);
      if (!profile.ok) return profile;
      if (entry.chainId !== profile.value.chainId) return refuse("not_found");
      if (signal.aborted) return refuse("cancelled");

      const { key, address: buyer } = profile.value;
      const reserved = await journal.reserve({ profile: key, entry, buyer });
      if (!reserved.ok) return reserved;
      const { operation, isNew } = reserved.value;
      const { operationId, state } = operation;
      if (isNew) {
        // The agent has its answer long before the end, so the purchase does not depend on its connection.
        const controller = new AbortController();
        running.set(operationId, { profileId: key.profileId, controller });
        const stopped = AbortSignal.any([controller.signal, closed.signal]);
        if (signal.aborted) controller.abort();
        startInBackground(() =>
          purchase(operation, caller, maxPrice, stopped).finally(() => running.delete(operationId)),
        );
      }
      return ok({ operationId, state });
    },

    get_purchase_status: async (caller, { operationId }) => {
      let found = await journal.read(operationId, caller.profile);
      if (!found.ok) return found;
      const { state } = found.value;
      const isOpen = mayHaveCharged(state) && state !== "verified" && state !== "conflict";
      if (isOpen && !running.has(operationId) && !settling.has(operationId)) {
        await settleOnce(found.value);
        found = await journal.read(operationId, caller.profile);
        if (!found.ok) return found;
      }
      return ok(describe(found.value));
    },

    resume: async () => {
      const recovered = await journal.recover();
      if (!recovered.ok) return recovered;
      // The signatures are gone, so only reads follow.
      for (const operation of recovered.value) {
        if (operation.state === "pending_verification") {
          startInBackground(() => settleUntilKnown(operation));
        }
      }
      return ok(undefined);
    },

    stop: (affected) => {
      for (const { profileId, controller } of running.values()) {
        if (affected === "all" || affected.profileId === profileId) controller.abort();
      }
    },

    idle: async () => {
      while (background.size > 0) await Promise.all(background);
    },

    close: async () => {
      closed.abort();
      await Promise.all(background);
    },
  };
}

/** All that an agent learns. The order, the nonce and the deadlines stay in the service. */
const describe = ({
  operationId,
  state,
  entry,
  txHash,
  opensAt,
  reason,
}: Operation): ToolOutput<"get_purchase_status"> => ({
  operationId,
  state,
  entry: formatReference(entry),
  ...(txHash !== undefined && { txHash }),
  ...(opensAt !== undefined && { opensAt: Number(opensAt) }),
  ...(reason !== undefined && { reason }),
});
