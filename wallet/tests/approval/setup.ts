import { privateKeyToAccount } from "viem/accounts";
import { ok, parseReference, refuse, type Result } from "#/contracts/public";
import type {
  ApprovalRequest,
  ApprovalScope,
  BoundCaller,
  CheckedOpening,
  Listing,
  PolicyScope,
  PurchaseSnapshot,
  Quote,
  Readiness,
} from "#/contracts/service";
import { orderValidator } from "#/security/order-validator";
import {
  createSigningCoordinator,
  type PaymentRequest,
  type ReadyProfile,
  toApprovalPayload,
} from "#/wallet/signing";
import * as fakes from "../support/fakes";

type Hex = `0x${string}`;

/** Made up from a repeated digit. It belongs to nobody and holds nothing. */
export const owner = privateKeyToAccount(`0x${"11".repeat(32)}`);
export const stranger = privateKeyToAccount(`0x${"22".repeat(32)}`);
export const buyer = owner.address.toLowerCase() as Hex;
export const entry = parseReference(fakes.entry);
export const caller: BoundCaller = {
  connectionId: "connection-1",
  client: "codex",
  profile: fakes.profileKey,
};

const { typedData } = fakes.quote as { typedData: { message: object } };
export const quote: Quote = {
  ...fakes.quote,
  typedData: { ...typedData, message: { ...typedData.message, from: buyer } },
};
export const listing: Listing = {
  round: fakes.round,
  entry: fakes.entry,
  seller: fakes.seller,
  commitHash: fakes.snapshot.entry.commitHash,
  envelopeReady: true,
};
export const payment = { caller, request: { entry, maxPrice: 50_000n }, quote, listing };

type SigningRequest = ReturnType<typeof toApprovalPayload>;

/** Only the fields and a wrong text: the signed text must not come from here. */
export const opening = {
  entry,
  buyer,
  message: "text of the market",
  expiresAt: fakes.snapshot.head.time + 240n,
} as unknown as CheckedOpening;

/**
 * Behaves like the native side: one decision for one exact request, used up by `sign`. The test chooses what the owner
 * and the signer do, and `events` shows the order of the calls.
 */
function fakeHost(signer: (request: SigningRequest) => Promise<Hex>) {
  const agreed = new Map<string, string>();
  const events: string[] = [];
  const asked: SigningRequest[] = [];
  const signed: SigningRequest[] = [];
  const host = {
    events,
    asked,
    signed,
    cancelled: [] as string[],
    decide: async (): Promise<Result<void>> => ok(undefined),
    signer,
    readiness: async () => ok(host.mode),
    mode: { mode: "wallet" } as Readiness,
    requestApproval: async (given: ApprovalRequest) => {
      const request = toApprovalPayload(given);
      events.push("ask");
      asked.push(request);
      const decision = await host.decide();
      if (!decision.ok) return decision;
      agreed.set(request.requestId, JSON.stringify(request));
      return ok({ expiresAt: given.deadline });
    },
    sign: async (given: ApprovalRequest): Promise<Result<Hex>> => {
      const request = toApprovalPayload(given);
      events.push("sign");
      signed.push(request);
      const known = agreed.get(request.requestId);
      agreed.delete(request.requestId);
      if (known === undefined) return refuse("cancelled");
      if (known !== JSON.stringify(request)) return refuse("order_mismatch");
      return ok(await host.signer(request));
    },
    withdrawApprovals: async (scope: ApprovalScope) => {
      if (scope.scope !== "request") throw new Error("Only one request is withdrawn here");
      events.push("cancel");
      host.cancelled.push(scope.requestId);
      agreed.delete(scope.requestId);
      return ok(undefined);
    },
  };
  return host;
}

/** Everything is right at first. A test changes one thing, before the question or while the owner thinks. */
export function setup() {
  const world = {
    chain: { ...fakes.snapshot, buyer } as PurchaseSnapshot,
    scope: { ...fakes.policyScope, address: buyer } as PolicyScope,
    profile: { ...fakes.profile, address: buyer } as ReadyProfile,
    isLocked: false,
    spending: ok(undefined) as Result<void>,
  };
  const clock = fakes.fakeClock(fakes.snapshot.head.time);
  const timeouts: { milliseconds: number; fire: () => void }[] = [];
  const host = fakeHost(signWith(owner));
  const coordinator = createSigningCoordinator({
    host,
    provider: { signPayment: host.sign, signOpening: host.sign },
    policies: { resolve: async () => ok(world.scope) },
    chain: { purchaseSnapshot: async () => ok(world.chain) },
    validator: orderValidator,
    currentProfile: () => (world.isLocked ? refuse("wallet_locked") : ok(world.profile)),
    maySpend: async () => world.spending,
    clock,
    startTimeout: (milliseconds) => {
      const controller = new AbortController();
      timeouts.push({ milliseconds, fire: () => controller.abort() });
      return controller.signal;
    },
  });
  const signal = new AbortController().signal;
  const pay = async (stop: AbortSignal = signal, request: PaymentRequest = payment) => {
    const prepared = await coordinator.preparePayment(request, stop);
    return prepared.ok ? coordinator.signPayment(prepared.value, stop) : prepared;
  };
  /** The wallet has the forecast, and the round began a second ago. */
  const open = (stop: AbortSignal = signal) => {
    const round = { ...world.chain.round, start: world.chain.head.time - 1n };
    world.chain = { ...world.chain, hasBought: true, round };
    return coordinator.signOpening({ caller, opening }, stop);
  };
  return { world, clock, timeouts, host, coordinator, signal, pay, open };
}

/** Stands in for Coinbase and for the native side, which builds the signed data from the fields of the request. */
export const signWith =
  (account: typeof owner) =>
  async ({ action }: SigningRequest): Promise<Hex> => {
    if (action.kind === "open") return account.signMessage({ message: openingText(action) });
    const { authorization, usdc } = action;
    return account.signTypedData({
      domain: { name: "USDC", version: "2", chainId: 84_532, verifyingContract: usdc as Hex },
      types: {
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
        from: authorization.from as Hex,
        to: authorization.to as Hex,
        nonce: authorization.nonce as Hex,
        value: BigInt(authorization.value),
        validAfter: 0n,
        validBefore: BigInt(authorization.validBefore),
      },
    });
  };

function openingText(action: Extract<SigningRequest["action"], { kind: "open" }>): string {
  const [chainId, market, id] = action.entry.split("/");
  return `youknow open\nchainId: ${chainId}\nmarket: ${market}\nentryId: ${id}\nbuyer: ${action.buyer}\nexpiresAt: ${action.expiresAt}`;
}
