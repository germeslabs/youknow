import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";
import { ok, parseReference, refuse, type Result } from "#/contracts/public";
import type {
  BoundCaller,
  ChainReader,
  MarketService,
  PaymentEvidence,
  PaymentReport,
  Profile,
} from "#/contracts/service";
import {
  createPurchases,
  type PaymentSigner,
  type PurchaseDependencies,
} from "#/wallet/service/purchase";
import { openJournal } from "#/wallet/storage";
import * as fakes from "../support/fakes";

type Hex = `0x${string}`;
type Order = Parameters<PurchaseDependencies["journal"]["recordChecked"]>[1];

export const caller: BoundCaller = {
  connectionId: fakes.connectionId,
  client: "codex",
  profile: fakes.profileKey,
};
/** Stands for a signature. It must never be seen outside the service. */
export const signature: Hex = `0x${"51".repeat(64)}1b`;
export const txHash: Hex = `0x${"aa".repeat(32)}`;
export const start = fakes.snapshot.head.time;
export const never = new AbortController().signal;

export function unwrap<Value>(result: Result<Value>): Value {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

/**
 * A market, a chain, an owner and a signer in memory, and the real journal in a file. A test changes one part. Waiting
 * moves the clock, so nothing here takes real time.
 */
export function setup() {
  const folder = mkdtempSync(join(tmpdir(), "youknow-buy-"));
  const path = join(folder, "journal.sqlite");
  const clock = fakes.fakeClock(start);
  const events: string[] = [];
  const signed: Order[] = [];
  const submitted: { orderId: string; signature: Hex; at: bigint }[] = [];
  const orders = fakes.fakeOrderValidator();

  const world = {
    clock,
    events,
    signed,
    submitted,
    snapshot: fakes.snapshot,
    profile: { ...fakes.profile } as Profile & { address: Hex },
    isIsolated: true,
    /** What the chain knows about the payment. */
    paid: undefined as Partial<PaymentEvidence> | undefined,
    isChainDown: false,
    /** So many attempts to save the end of a purchase fail. */
    lostEnds: 0,
    /** A safe block is this much older. */
    safeLag: 60n,
    /** Runs while the owner looks at the window. */
    decide: async (): Promise<Result<void>> => ok(undefined),
    /** Runs after the signature, before the purchase has it. */
    afterSignature: () => {},
    rules: async (): Promise<Result<unknown>> => ok({}),
    listing: async () => ok(fakes.listing) as Result<typeof fakes.listing>,
    prepareBuy: async (): ReturnType<MarketService["prepareBuy"]> =>
      ok({ state: "sign", quote: fakes.quote }),
    /** The answers to the submissions in their order. The last one repeats. */
    reports: [accept] as ((world: { pay: () => void }) => Promise<Result<PaymentReport>>)[],
    /** The market sends the transaction, and the chain takes it. */
    pay: (facts: Partial<PaymentEvidence> = {}) => {
      world.paid = {
        authorization: {
          state: "transferred",
          txHash,
          to: fakes.market,
          amount: fakes.snapshot.entry.price,
        },
        isAccounted: true,
        purchase: { state: "bought", txHash },
        ...facts,
      };
    },
  };

  const chain: Pick<ChainReader, "purchaseSnapshot" | "paymentEvidence"> = {
    purchaseSnapshot: async () =>
      world.isChainDown ? refuse("chain_unavailable") : ok(world.snapshot),
    paymentEvidence: async (question, at) => {
      if (world.isChainDown) return refuse("chain_unavailable");
      const time = clock.now() - (at === "safe" ? world.safeLag : 0n);
      return ok({
        ...question,
        usdc: fakes.usdc,
        head: { ...fakes.snapshot.head, time },
        isSafe: at === "safe",
        authorization: { state: "unused" },
        recorded: {
          seller: fakes.snapshot.entry.seller,
          commitHash: fakes.snapshot.entry.commitHash,
        },
        isAccounted: false,
        purchase: { state: "not_bought" },
        returnedIn: undefined,
        ...world.paid,
      });
    },
  };

  /** Checks the price like the coordinator: before the question and after the answer. */
  const signer: PaymentSigner = {
    preparePayment: async ({ request, quote, listing }) => {
      const { profile, snapshot } = world;
      const policy = fakes.policyScope;
      const order = orders.check({ request, profile, quote, listing, policy, chain: snapshot });
      return order.ok ? ok({ order: order.value }) : order;
    },
    signPayment: async ({ order }, signal) => {
      events.push("ask");
      const decision = await world.decide();
      if (signal.aborted) return refuse("cancelled");
      if (!decision.ok) return decision;
      if (world.snapshot.entry.price !== order.authorization.value) return refuse("order_mismatch");
      events.push("sign");
      const { orderId, seller, commitHash, deadlines, authorization } = order;
      const { nonce, value } = authorization;
      signed.push({ orderId, seller, commitHash, deadlines, nonce, value });
      world.afterSignature();
      return ok({ order, signature });
    },
  };

  function startService() {
    const journal = unwrap(openJournal({ path, mayCreate: true, clock }));
    const purchases = createPurchases({
      rules: { get_rules: () => world.rules() as never },
      market: {
        readListing: () => world.listing(),
        prepareBuy: () => {
          events.push("order");
          return world.prepareBuy();
        },
        submitBuy: async (payment) => {
          submitted.push({ ...payment, at: clock.now() });
          const report = world.reports[submitted.length - 1] ?? world.reports.at(-1);
          return report ? report(world) : refuse("pending_verification");
        },
      },
      chain,
      signer,
      journal: {
        ...journal,
        advance: async (...move) => {
          const isEnd = move[2] === "cancelled" || move[2] === "refused";
          if (isEnd && world.lostEnds-- > 0) return refuse("storage_unavailable");
          return journal.advance(...move);
        },
      },
      host: {
        readiness: async () =>
          ok(
            world.isIsolated
              ? { mode: "wallet" }
              : { mode: "reads_only", reason: "unproven_isolation" },
          ),
      },
      currentProfile: () => ok(world.profile),
      clock,
      wait: async (seconds, signal) => {
        if (!signal.aborted) clock.advance(BigInt(seconds));
      },
    });
    return { journal, purchases };
  }

  let service = startService();
  onTestFinished(async () => {
    await service.purchases.close();
    service.journal.close();
    rmSync(folder, { recursive: true });
  });

  const buy = (maxPrice = "50000", who = caller, signal = never) =>
    service.purchases.buy_forecast(who, { entry: fakes.entry, maxPrice }, signal);
  const status = async (operationId: string) =>
    unwrap(await service.purchases.get_purchase_status(caller, { operationId }, never));
  return {
    world,
    buy,
    status,
    purchases: () => service.purchases,
    /** Buys, waits for the end of the background work and reads what an agent would see. */
    finish: async (maxPrice?: string) => {
      const { operationId } = unwrap(await buy(maxPrice));
      await service.purchases.idle();
      return status(operationId);
    },
    /** The old service does not finish anything: what it had in memory is lost. */
    restart: async () => {
      service.journal.close();
      service = startService();
      unwrap(await service.purchases.resume());
    },
  };
}

export const report = (state: PaymentReport["state"], hash?: Hex) => async () =>
  ok<PaymentReport>({ state, entry: fakes.entry, txHash: hash });
/** The transaction is on the chain when the market answers. */
export async function accept({ pay }: { pay: () => void }): Promise<Result<PaymentReport>> {
  pay();
  return ok({ state: "done", entry: fakes.entry, txHash });
}
/** The market has the signature and pays, but its answer never arrives. */
export async function acceptAndLose({ pay }: { pay: () => void }): Promise<Result<PaymentReport>> {
  pay();
  return refuse("pending_verification");
}
export const lose = async () => refuse("pending_verification");

export const entry = parseReference(fakes.entry);
