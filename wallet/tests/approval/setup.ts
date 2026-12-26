import { privateKeyToAccount } from "viem/accounts";
import { ok, parseReference, refuse, type Result } from "#/contracts/public";
import type {
  BoundCaller,
  CheckedOpening,
  PolicyScope,
  PurchaseSnapshot,
  Quote,
} from "#/contracts/service";
import { orderValidator } from "#/security/order-validator";
import {
  createSigningCoordinator,
  type PaymentRequest,
  type ReadyProfile,
  type SigningHost,
  type SigningRequest,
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
export const payment = { caller, request: { entry, maxPrice: 50_000n }, quote };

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
function fakeHost(signer: (request: SigningRequest) => Promise<unknown>) {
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
    ask: async (request: SigningRequest) => {
      events.push("ask");
      asked.push(request);
      const decision = await host.decide();
      if (decision.ok) agreed.set(request.requestId, JSON.stringify(request));
      return decision;
    },
    sign: async (request: SigningRequest) => {
      events.push("sign");
      signed.push(request);
      const known = agreed.get(request.requestId);
      agreed.delete(request.requestId);
      if (known === undefined) return refuse("cancelled");
      if (known !== JSON.stringify(request)) return refuse("order_mismatch");
      return ok(await host.signer(request));
    },
    cancel: (requestId: string) => {
      events.push("cancel");
      host.cancelled.push(requestId);
      agreed.delete(requestId);
    },
  };
  return host satisfies SigningHost;
}

/** Everything is right at first. A test changes one thing, before the question or while the owner thinks. */
export function setup() {
  const world = {
    chain: { ...fakes.snapshot, buyer } as PurchaseSnapshot,
    scope: { ...fakes.policyScope, address: buyer } as PolicyScope,
    profile: { ...fakes.profile, address: buyer } as ReadyProfile,
    isIsolated: true,
    isLocked: false,
  };
  const clock = fakes.fakeClock(fakes.snapshot.head.time);
  const timeouts: { milliseconds: number; fire: () => void }[] = [];
  const host = fakeHost(signWith(owner));
  const coordinator = createSigningCoordinator({
    host,
    guard: {
      readiness: async () =>
        world.isIsolated
          ? { mode: "wallet" }
          : { mode: "reads_only", reason: "unproven_isolation" },
    },
    policies: { resolve: async () => ok(world.scope) },
    chain: { purchaseSnapshot: async () => ok(world.chain) },
    validator: orderValidator,
    currentProfile: () => (world.isLocked ? refuse("wallet_locked") : ok(world.profile)),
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
      domain: { name: "USDC", version: "2", chainId: 84_532, verifyingContract: usdc },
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
        ...authorization,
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
