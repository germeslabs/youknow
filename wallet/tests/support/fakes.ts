import { isDeepStrictEqual } from "node:util";
import {
  canMovePurchase,
  formatReference,
  holdsReservation,
  mayHaveCharged,
  ok,
  parseReference,
  type PurchaseState,
  refuse,
  type ToolOutput,
} from "#/contracts/public";
import type {
  ApprovalRequest,
  BoundCaller,
  ChainReader,
  CheckedOrder,
  Clock,
  Listing,
  MarketService,
  NativeHost,
  Operation,
  OperationStore,
  OrderValidator,
  PaymentEvidence,
  PolicyScope,
  PolicyVerifier,
  Profile,
  ProfileKey,
  PurchaseSnapshot,
  Quote,
  Settlement,
  WalletProvider,
  WalletService,
} from "#/contracts/service";
import { canSubmit, latestValidBefore, submitBefore } from "#/contracts/service";

/** Deterministic stand-ins for every interface of the service. They know no key, no network and no real signature. */

export const market = "0xbc998949ca83db2b051a9fe3d9332c66830d9093";
export const usdc = "0x036cbd53842c5426634e7929541ec2318f3dcf7e";
export const buyer = `0x${"b1".repeat(20)}` as const;
export const seller = `0x${"5e".repeat(20)}` as const;
export const entry = `84532/${market}/7`;
export const round = `84532/${market}/3`;

/** Text that no TypeScript program of ours may ever see. */
export const marker = {
  keyId: "MARKER-KEY-ID",
  keySecret: "MARKER-KEY-SECRET",
  walletSecret: "MARKER-WALLET-SECRET",
};

/** Safe when checked, unsafe if the serializer consults the original object again. */
export function changingResult(trap: "toJSON" | "getter") {
  let reads = 0;
  const value = {
    get state() {
      reads += 1;
      return reads === 1 ? "ready" : marker.keySecret;
    },
  };
  if (trap === "toJSON")
    Object.defineProperty(value, "toJSON", { value: () => ({ state: marker.keySecret }) });
  return { value: value as { state: "ready" }, reads: () => reads };
}

export const connectionId = "c0".repeat(16);
export const profileKey: ProfileKey = {
  installationId: "install-1",
  profileId: "buyer",
  generation: 1,
};
export const profile: Profile & { address: `0x${string}` } = {
  key: profileKey,
  state: "ready",
  chainId: 84_532,
  address: buyer,
  maxPrice: 1_000_000n,
};

export function fakeClock(start: bigint): Clock & { advance: (seconds: bigint) => void } {
  let now = start;
  return {
    now: () => now,
    advance: (seconds) => {
      now += seconds;
    },
  };
}

/** Accepts one installation and one profile, and only from a process that the host has verified. */
export const fakeBind =
  (isKnownProcess = true) =>
  async (wanted: { installationId: string; profileId: string }) =>
    isKnownProcess &&
    wanted.installationId === profileKey.installationId &&
    wanted.profileId === profileKey.profileId
      ? ok<BoundCaller>({ connectionId, client: "codex", profile: profileKey })
      : refuse("unbound");

/** A stand-in for the host-built call. No provider tool, typed data or signing text crosses the test channel. */
export const fakeSignCall = (requestId: string) => ({
  jsonrpc: "2.0" as const,
  id: 1,
  method: "tools/call",
  params: { name: "test_sign", arguments: { requestId } },
});

/** Shared by the service interface and the wire tests. The fake CLI only knows tools/list and one synthetic call. */
export function fakeCdpGate<Request extends { requestId: string }>() {
  const approvals = new Map<string, Request>();
  return {
    approve: (request: Request) => approvals.set(request.requestId, structuredClone(request)),
    withdraw: (requestId?: string) => {
      if (requestId === undefined) approvals.clear();
      else approvals.delete(requestId);
    },
    open: (request?: Request) => {
      if (request) {
        const approved = approvals.get(request.requestId);
        approvals.delete(request.requestId);
        if (!isDeepStrictEqual(approved, request)) return undefined;
      }
      const allowed = request && fakeSignCall(request.requestId);
      let closed = false;
      return {
        allows: (message: Record<string, unknown>) => {
          if (closed) return false;
          if (!allowed && message.method === "tools/list") return true;
          closed = true;
          return allowed !== undefined && isDeepStrictEqual(message, allowed);
        },
        close: () => {
          closed = true;
        },
      };
    },
  };
}

/**
 * The native host without a window, a store or a CLI. It keeps the rule that matters most: an approval opens one signing
 * connection, and only for the same request. `answer` plays the CLI.
 */
export function fakeNativeHost({
  owner = "approve",
  isIsolated = true,
  answer = () => undefined,
}: {
  owner?: "approve" | "decline";
  isIsolated?: boolean;
  answer?: (message: Record<string, unknown>) => Record<string, unknown> | undefined;
} = {}): NativeHost & { lock: (isLocked: boolean) => void; opened: string[] } {
  const gate = fakeCdpGate<ApprovalRequest>();
  const opened: string[] = [];
  let active: { profile: ProfileKey; address: `0x${string}` } | undefined;
  let staged: ProfileKey | undefined;
  let isLocked = false;
  let count = 0;

  const matches = (current: ProfileKey | undefined, key: ProfileKey) =>
    current?.installationId === key.installationId &&
    current.profileId === key.profileId &&
    current.generation === key.generation;

  return {
    opened,
    lock: (value) => {
      isLocked = value;
      gate.withdraw();
    },
    publishView: async () => ok(undefined),
    showWindow: async () => ok(undefined),
    readiness: async () =>
      ok(isIsolated ? { mode: "wallet" } : { mode: "reads_only", reason: "unproven_isolation" }),
    credentialState: async () => (isLocked ? refuse("wallet_locked") : ok({ active, staged })),
    importCredentials: async (profileId) => {
      if (isLocked) return refuse("wallet_locked");
      count += 1;
      staged = { installationId: profileKey.installationId, profileId, generation: count };
      return ok(staged);
    },
    commitCredentials: async (key, address) => {
      if (isLocked) return refuse("wallet_locked");
      if (!matches(staged, key)) return refuse("unbound");
      gate.withdraw();
      active = { profile: { ...key }, address };
      staged = undefined;
      return ok(undefined);
    },
    removeBindings: async () => ok(undefined),
    eraseCredentials: async (key) => {
      if (isLocked) return refuse("delete_pending");
      if (matches(active?.profile, key)) {
        gate.withdraw();
        active = undefined;
      }
      if (matches(staged, key)) staged = undefined;
      return ok(undefined);
    },
    requestApproval: async (request, signal) => {
      if (signal.aborted) return refuse("cancelled");
      if (isLocked) return refuse("wallet_locked");
      if (!matches(active?.profile, request.caller.profile)) return refuse("unbound");
      if (owner === "decline") return refuse("consent_declined");
      gate.approve(request);
      return ok({ expiresAt: request.deadline });
    },
    withdrawApprovals: async (scope) => {
      gate.withdraw(scope.scope === "request" ? scope.requestId : undefined);
      return ok(undefined);
    },
    openCdp: async (purpose) => {
      if (isLocked) return refuse("wallet_locked");
      const request = purpose.kind === "sign" ? purpose.request : undefined;
      if (request && !matches(active?.profile, request.caller.profile)) {
        gate.withdraw(request.requestId);
        return refuse("unbound");
      }
      const connection = gate.open(request);
      if (!connection) return refuse("cancelled");
      opened.push(purpose.kind);
      return ok({
        exchange: async (message) => {
          if (request && (isLocked || !matches(active?.profile, request.caller.profile)))
            connection.close();
          return connection.allows(message) ? ok(answer(message)) : refuse("provider_unavailable");
        },
        close: connection.close,
      });
    },
  };
}

export const policyScope: PolicyScope = {
  profile: profileKey,
  address: buyer,
  chainId: 84_532,
  revision: "policy-1",
  payments: { markets: [market], maxValue: 1_000_000n },
  openings: { markets: [market] },
};

export const fakePolicyVerifier = (
  scope: PolicyScope | undefined = policyScope,
): PolicyVerifier => ({
  resolve: async (_, address) =>
    scope?.address === address ? ok(scope) : refuse("policy_unverified"),
});

const nonce = `0x${"a1".repeat(32)}` as const;

/** A round that begins 100 seconds after the block. */
export const snapshot: PurchaseSnapshot = {
  buyer,
  nonce,
  head: {
    chainId: 84_532,
    blockNumber: 80_000_000n,
    blockHash: `0x${"0b".repeat(32)}`,
    time: 1_800_000_000n,
  },
  market,
  usdc,
  round: {
    roundId: 3n,
    start: 1_800_000_100n,
    end: 1_800_003_400n,
    assets: [`0x${"e1".repeat(32)}`],
    isVoided: false,
  },
  entry: {
    entryId: 7n,
    roundId: 3n,
    seller,
    commitHash: `0x${"c0".repeat(32)}`,
    price: 50_000n,
    copiesLeft: 3n,
  },
  hasBought: false,
  buyerBalance: 1_000_000n,
  buyerHasCode: false,
  isNonceUsed: false,
};

export const fakeChainReader = (chain: PurchaseSnapshot = snapshot): ChainReader => ({
  head: async () => ok(chain.head),
  purchaseSnapshot: async ({ entry: wanted }) =>
    wanted.id === chain.entry.entryId && wanted.market === chain.market
      ? ok(chain)
      : refuse("not_found"),
  hasCode: async () => ok(chain.buyerHasCode),
  usdcBalance: async () => ok(chain.buyerBalance),
  isNonceUsed: async () => ok(chain.isNonceUsed ?? false),
  /** Nothing was paid. A test about a payment brings its own facts. */
  paymentEvidence: async (question, at) =>
    ok({
      ...question,
      usdc: chain.usdc,
      head: chain.head,
      isSafe: at === "safe",
      authorization: { state: "unused" },
      recorded: { seller: chain.entry.seller, commitHash: chain.entry.commitHash },
      isAccounted: false,
      purchase: { state: "not_bought" },
      returnedIn: undefined,
    }),
});

const validBefore = latestValidBefore(snapshot.head.time, snapshot.round.start);

/** What the market answers to `prepare_buy` for `snapshot`. */
export const quote: Quote = {
  orderId: "order-1",
  expiresAt: submitBefore(snapshot.round.start, validBefore),
  price: snapshot.entry.price,
  entry,
  typedData: {
    domain: { name: "USDC", version: "2", chainId: 84_532, verifyingContract: usdc },
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" },
      ],
      TransferWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "TransferWithAuthorization",
    message: {
      from: buyer,
      to: market,
      value: "50000",
      validAfter: "0",
      validBefore: String(validBefore),
      nonce,
    },
  },
};

/** What `get_round` says about the entry of `snapshot`. */
export const listing: Listing = {
  round,
  entry,
  seller,
  commitHash: snapshot.entry.commitHash,
  envelopeReady: true,
};

/** Counts payments, so that a test can show that nothing was sent twice. */
export function fakeMarketService(): MarketService & { payments: string[] } {
  const payments: string[] = [];
  return {
    payments,
    readListing: async () => ok(listing),
    prepareBuy: async () => ok({ state: "sign", quote }),
    submitBuy: async ({ orderId }) => {
      payments.push(orderId);
      return ok({ state: "queued", entry, txHash: undefined });
    },
    challengeForecast: async () => ok({ state: "wait", retryAfterSeconds: 100 }),
    openForecast: async () => refuse("not_bought"),
  };
}

/** Checks nothing but `maxPrice`: it only gives the later steps an order. The real checks are ticket W11. */
export const fakeOrderValidator = (): OrderValidator => ({
  check: ({ request, chain }) =>
    chain.entry.price > request.maxPrice
      ? refuse("price_too_high")
      : ok(
          Object.freeze({
            orderId: quote.orderId,
            entry: request.entry,
            roundId: chain.round.roundId,
            seller: chain.entry.seller,
            commitHash: chain.entry.commitHash,
            usdc: chain.usdc,
            authorization: {
              from: buyer,
              to: chain.market,
              value: chain.entry.price,
              validAfter: 0n,
              validBefore,
              nonce,
            },
            deadlines: { submitBefore: submitBefore(chain.round.start, validBefore), validBefore },
          }) as unknown as CheckedOrder,
        ),
  isSameOrder: (one, other) => one.orderId === other.orderId,
});

/** Counts signatures: a test can show that a refusal came before the signer. */
export function fakeWalletProvider(): WalletProvider & { signatures: string[] } {
  const signatures: string[] = [];
  const sign = (requestId: string) => {
    signatures.push(requestId);
    return ok(`0x${"51".repeat(64)}1b` as const);
  };
  return {
    signatures,
    listAccounts: async () => ok([{ address: buyer, name: "buyer" }]),
    getAccount: async (_, address) =>
      address === buyer ? ok({ address, name: "buyer" }) : refuse("not_found"),
    usdcBalance: async () => ok(1_000_000n),
    readPolicies: async () => ok({ policies: [] }),
    signPayment: async ({ requestId }) => sign(requestId),
    signOpening: async ({ requestId }) => sign(requestId),
  };
}

const sameHex = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

export function fakeOperationStore(
  clock: Clock = fakeClock(snapshot.head.time),
): OperationStore & { breakStorage: () => void } {
  const operations = new Map<string, Operation>();
  let isBroken = false;
  const save = (operation: Operation) => {
    operations.set(operation.operationId, operation);
    return ok(operation);
  };
  const isSameProfile = (one: ProfileKey, other: ProfileKey) =>
    one.installationId === other.installationId && one.profileId === other.profileId;
  return {
    breakStorage: () => {
      isBroken = true;
    },
    reserve: async ({ profile: owner, entry: wanted, buyer: payer }) => {
      if (isBroken) return refuse("storage_unavailable");
      const holder = [...operations.values()].find(
        (operation) =>
          holdsReservation(operation.state) &&
          sameHex(operation.buyer, payer) &&
          formatReference(operation.entry) === formatReference(wanted),
      );
      if (holder) {
        return isSameProfile(holder.profile, owner)
          ? ok({ operation: holder, isNew: false })
          : refuse("operation_in_progress");
      }
      const operation: Operation = {
        operationId: `op_${String(operations.size + 1).padStart(32, "0")}`,
        profile: owner,
        entry: wanted,
        buyer: payer,
        state: "reserved",
        payment: undefined,
        txHash: undefined,
        opensAt: undefined,
        reason: undefined,
      };
      save(operation);
      return ok({ operation, isNew: true });
    },
    recordChecked: async (operationId, payment) => {
      const operation = operations.get(operationId);
      if (isBroken) return refuse("storage_unavailable");
      if (operation?.state !== "reserved") return refuse("not_found");
      const isTaken = [...operations.values()].some(
        (other) =>
          sameHex(other.buyer, operation.buyer) &&
          holdsReservation(other.state) &&
          other.payment !== undefined &&
          sameHex(other.payment.nonce, payment.nonce),
      );
      return isTaken ? refuse("order_mismatch") : save({ ...operation, payment, state: "checked" });
    },
    advance: async (operationId, from, to, facts = {}) => {
      const operation = operations.get(operationId);
      if (isBroken) return refuse("storage_unavailable");
      if (operation?.state !== from || !canMovePurchase(from, to) || settled.has(to))
        return refuse("internal");
      if (to === "submitted") {
        if (!operation.payment) return refuse("internal");
        if (!canSubmit(clock.now(), operation.payment.deadlines)) return refuse("order_expired");
      }
      return save({ ...operation, ...facts, state: to });
    },
    settle: async (operationId, evidence) => {
      const operation = operations.get(operationId);
      if (isBroken) return refuse("storage_unavailable");
      if (!operation?.payment || !mayHaveCharged(operation.state) || settled.has(operation.state))
        return refuse("internal");
      if (
        !sameHex(operation.buyer, evidence.buyer) ||
        formatReference(operation.entry) !== formatReference(evidence.entry) ||
        operation.entry.chainId !== evidence.head.chainId ||
        !sameHex(operation.payment.nonce, evidence.nonce)
      )
        return refuse("order_mismatch");
      const settlement = settle(operation.payment, evidence);
      if (settlement.state === "pending_verification") return ok({ operation, settlement });
      const { state, txHash } = settlement;
      save({ ...operation, state, txHash });
      return ok({ operation: { ...operation, state, txHash }, settlement });
    },
    read: async (operationId, owner) => {
      const operation = operations.get(operationId);
      return operation && isSameProfile(operation.profile, owner)
        ? ok(operation)
        : refuse("not_found");
    },
    recover: async () => {
      if (isBroken) return refuse("storage_unavailable");
      const unfinished = [...operations.values()].filter(
        ({ state }) => holdsReservation(state) && !isFinal(state),
      );
      for (const operation of unfinished) {
        save({
          ...operation,
          state: mayHaveCharged(operation.state) ? "pending_verification" : "cancelled",
        });
      }
      return ok(unfinished.map(({ operationId }) => operations.get(operationId) as Operation));
    },
  };
}

const settled = new Set<PurchaseState>(["verified", "not_charged", "conflict"]);

/** Only the plain cases. The real journal of W13 decides all of them. */
function settle(
  payment: NonNullable<Operation["payment"]>,
  { authorization, isAccounted, isSafe, head, purchase, recorded }: PaymentEvidence,
): Settlement {
  if (authorization.state === "transferred") {
    const { txHash } = authorization;
    const isSame =
      recorded &&
      sameHex(recorded.seller, payment.seller) &&
      sameHex(recorded.commitHash, payment.commitHash);
    if (isAccounted && purchase.state === "bought" && isSame) return { state: "verified", txHash };
    return isSafe
      ? { state: "conflict", txHash, reason: isSame ? "no_matching_purchase" : "another_forecast" }
      : { state: "pending_verification", reason: "awaiting_safe_block" };
  }
  if (head.time < payment.deadlines.validBefore)
    return { state: "pending_verification", reason: "authorization_still_valid" };
  return isSafe && authorization.state === "unused"
    ? { state: "not_charged", txHash: undefined, reason: "authorization_expired" }
    : { state: "pending_verification", reason: "awaiting_safe_block" };
}

const isFinal = (state: PurchaseState) => state === "verified" || state === "conflict";

/** Answers with fixed, safe values. A test replaces the call it is about. */
export function fakeWalletService(overrides: Partial<WalletService> = {}): WalletService {
  const operationId = `op_${"0a".repeat(16)}`;
  const wallet: ToolOutput<"get_wallet"> = {
    state: "ready",
    chainId: 84_532,
    address: buyer,
    balance: "1000000",
    canBuy: true,
    maxPrice: "1000000",
    markets: [market],
    checks: { address: true, policy: true, signature: false },
  };
  return {
    setup_wallet: async () => ok({ state: "unconfigured" }),
    get_wallet: async () => ok(wallet),
    buy_forecast: async () => ok({ operationId, state: "reserved" }),
    get_purchase_status: async (_, input) =>
      input.operationId === operationId
        ? ok({ operationId, state: "awaiting_consent", entry })
        : refuse("not_found"),
    open_forecast: async (_, input) =>
      ok({
        state: "wait",
        entry: formatReference(parseReference(input.entry)),
        opensAt: 1_800_000_100,
        retryAfterSeconds: 100,
      }),
    ...overrides,
  };
}
