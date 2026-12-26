import {
  canMovePurchase,
  formatReference,
  holdsReservation,
  mayHaveCharged,
  ok,
  parseReference,
  type PurchaseState,
  refuse,
  type Result,
  type ToolOutput,
} from "#/contracts/public";
import type {
  Approval,
  ApprovalRequest,
  ApprovalService,
  BoundCaller,
  BuyerSecrets,
  ChainReader,
  CheckedOrder,
  Clock,
  MarketService,
  Operation,
  OperationStore,
  OrderValidator,
  PlatformGuard,
  PolicyScope,
  PolicyVerifier,
  Profile,
  ProfileKey,
  PurchaseSnapshot,
  Quote,
  SecretStore,
  WalletProvider,
  WalletService,
} from "#/contracts/service";
import { latestValidBefore, submitBefore } from "#/contracts/service";

/** Deterministic stand-ins for every interface of the service. They know no key, no network and no real signature. */

export const market = "0xbc998949ca83db2b051a9fe3d9332c66830d9093";
export const usdc = "0x036cbd53842c5426634e7929541ec2318f3dcf7e";
export const buyer = `0x${"b1".repeat(20)}` as const;
export const seller = `0x${"5e".repeat(20)}` as const;
export const entry = `84532/${market}/7`;
export const round = `84532/${market}/3`;

/** Text that must never be seen outside the fake store. */
export const marker = {
  keyId: "MARKER-KEY-ID",
  keySecret: "MARKER-KEY-SECRET",
  walletSecret: "MARKER-WALLET-SECRET",
};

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

/** Accepts one process, one installation and one profile. */
export function fakeGuard({
  processId = 100,
  isIsolated = true,
  isOwnerPresent = true,
} = {}): PlatformGuard {
  return {
    verifyPeer: async (peer, { installationId, profileId }) =>
      peer.processId === processId &&
      installationId === profileKey.installationId &&
      profileId === profileKey.profileId
        ? ok<BoundCaller>({ connectionId: "connection-1", client: "codex", profile: profileKey })
        : refuse("unbound"),
    readiness: async () =>
      isIsolated ? { mode: "wallet" } : { mode: "reads_only", reason: "unproven_isolation" },
    verifyOwner: async (requestId) =>
      isOwnerPresent ? ok({ requestId, expiresAt: 4_000_000_000n }) : refuse("consent_declined"),
  };
}

export function fakeSecretStore(): SecretStore & { lock: (isLocked: boolean) => void } {
  const staged = new Map<string, BuyerSecrets>();
  const active = new Map<string, BuyerSecrets>();
  let isLocked = false;
  let generation = 0;
  const id = ({ installationId, profileId, generation }: ProfileKey) =>
    `${installationId}/${profileId}/${generation}`;
  const whenOpen = <Value>(use: () => Result<Value>) =>
    isLocked ? refuse("wallet_locked") : use();
  return {
    lock: (value) => {
      isLocked = value;
    },
    stage: async ({ installationId, profileId }, secrets) =>
      whenOpen(() => {
        generation += 1;
        const key = { installationId, profileId, generation };
        staged.set(id(key), { ...secrets });
        return ok(key);
      }),
    commit: async (key) =>
      whenOpen(() => {
        const secrets = staged.get(id(key));
        if (!secrets) return refuse("storage_unavailable");
        active.set(id(key), secrets);
        staged.delete(id(key));
        return ok(undefined);
      }),
    reopen: async (key) =>
      whenOpen(() => (active.has(id(key)) ? ok(undefined) : refuse("wallet_not_configured"))),
    withSecrets: async (key, purpose, use) => {
      if (isLocked) return refuse("wallet_locked");
      const secrets =
        active.get(id(key)) ?? (purpose === "read_account" ? staged.get(id(key)) : undefined);
      if (!secrets) return refuse("wallet_not_configured");
      const { keyId, keySecret, walletSecret } = secrets;
      const lent = purpose === "sign" ? { keyId, keySecret, walletSecret } : { keyId, keySecret };
      return ok(await use(lent as Parameters<typeof use>[0]));
    },
    erase: async (key) =>
      whenOpen(() => {
        staged.delete(id(key));
        active.delete(id(key));
        return ok(undefined);
      }),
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

/** Counts payments, so that a test can show that nothing was sent twice. */
export function fakeMarketService(): MarketService & { payments: string[] } {
  const payments: string[] = [];
  return {
    payments,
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
    signPayment: async (_, { requestId }) => sign(requestId),
    signOpening: async (_, { requestId }) => sign(requestId),
  };
}

/** The owner's answer is given in advance. An approval works once and only for its own request. */
export function fakeApprovalService(answer: "approve" | "decline" = "approve"): ApprovalService {
  const open = new Map<string, Approval>();
  return {
    ask: async <Kind extends "pay" | "open">(
      request: ApprovalRequest<Kind>,
      signal: AbortSignal,
    ) => {
      if (signal.aborted) return refuse("cancelled");
      if (answer === "decline") return refuse("consent_declined");
      const approval = Object.freeze({ ...request }) as unknown as Approval<Kind>;
      open.set(request.requestId, approval as unknown as Approval);
      return ok(approval);
    },
    consume: (approval, now) => {
      if (open.get(approval.requestId) !== approval) return refuse("cancelled");
      open.delete(approval.requestId);
      const { generation, profileId } = approval.caller.profile;
      const isSame =
        generation === now.caller.profile.generation &&
        profileId === now.caller.profile.profileId &&
        approval.caller.connectionId === now.caller.connectionId &&
        approval.policyRevision === now.policyRevision;
      if (!isSame) return refuse("cancelled");
      return now.time <= approval.deadline ? ok(undefined) : refuse("consent_expired");
    },
    invalidate: (profileId) => {
      for (const [id, { caller }] of open)
        if (caller.profile.profileId === profileId) open.delete(id);
    },
  };
}

export function fakeOperationStore(): OperationStore & { breakStorage: () => void } {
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
          operation.buyer === payer &&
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
          other.buyer === operation.buyer &&
          holdsReservation(other.state) &&
          other.payment?.nonce === payment.nonce,
      );
      return isTaken ? refuse("order_mismatch") : save({ ...operation, payment, state: "checked" });
    },
    advance: async (operationId, from, to, facts = {}) => {
      const operation = operations.get(operationId);
      if (isBroken) return refuse("storage_unavailable");
      if (operation?.state !== from || !canMovePurchase(from, to)) return refuse("internal");
      return save({ ...operation, ...facts, state: to });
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
