import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";
import { mayHaveCharged, ok, refuse, type Result } from "#/contracts/public";
import {
  type ApprovalRequest,
  type BoundCaller,
  type ChainReader,
  type CredentialState,
  latestValidBefore,
  type Operation,
  type PaymentEvidence,
  type PaymentReport,
  type PolicyScope,
  type ProfileKey,
  type PurchaseSnapshot,
  type Quote,
  submitBefore,
} from "#/contracts/service";
import { orderValidator } from "#/security/order-validator";
import { createProfileLifecycle, type ProfileLifecycle } from "#/wallet/service/profile-lifecycle";
import { createPurchases } from "#/wallet/service/purchase";
import {
  createSigningCoordinator,
  type SigningCoordinator,
  toApprovalPayload,
} from "#/wallet/signing";
import { openJournal } from "#/wallet/storage";
import { openProfileStore } from "#/wallet/storage/profiles";
import { owner, signWith, stranger } from "../approval/setup";
import * as fakes from "../support/fakes";

type Hex = `0x${string}`;

export const address = owner.address.toLowerCase() as Hex;
export const otherAddress = stranger.address.toLowerCase() as Hex;
export const installationId = "install-1";
export const profileId = "buyer";
const txHash: Hex = `0x${"aa".repeat(32)}`;
/** The longest life of a signature and the distance of two nodes. */
export const HOLD = 330n;
const never = new AbortController().signal;

export function unwrap<Value>(result: Result<Value>): Value {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

/** The store of the system with several profiles. A deletion can stop in the middle. */
function fakeVault() {
  const profiles = new Map<string, CredentialState>();
  const generations = new Map<string, number>();
  const empty: CredentialState = { active: undefined, staged: undefined };
  const vault = {
    isLocked: false,
    /** A deletion takes the active set away and fails with the rest. */
    isStuck: false,
    read: (id: string) => profiles.get(id) ?? empty,
    credentialState: async (id: string): Promise<Result<CredentialState>> =>
      vault.isLocked ? refuse("wallet_locked") : ok(vault.read(id)),
    importCredentials: async (id: string): Promise<Result<ProfileKey>> => {
      if (vault.isLocked) return refuse("wallet_locked");
      const generation = (generations.get(id) ?? 0) + 1;
      generations.set(id, generation);
      const staged = { installationId, profileId: id, generation };
      profiles.set(id, { ...vault.read(id), staged });
      return ok(staged);
    },
    commitCredentials: async (key: ProfileKey, chosen: Hex): Promise<Result<void>> => {
      if (vault.isLocked) return refuse("wallet_locked");
      if (vault.read(key.profileId).staged?.generation !== key.generation) return refuse("unbound");
      const active = { profile: key, address: chosen };
      profiles.set(key.profileId, { active, staged: undefined });
      return ok(undefined);
    },
    eraseCredentials: async (key: ProfileKey): Promise<Result<void>> => {
      if (vault.isLocked) return refuse("wallet_locked");
      if (key.generation !== generations.get(key.profileId)) return refuse("unbound");
      if (vault.isStuck) {
        profiles.set(key.profileId, { ...vault.read(key.profileId), active: undefined });
        return refuse("delete_pending");
      }
      profiles.delete(key.profileId);
      return ok(undefined);
    },
  };
  return vault;
}

/**
 * The real lifecycle, coordinator, purchases, journal and record of the profile, on two files. The store of the system,
 * the window, Coinbase, the market and the chain are in memory. Waiting moves the clock.
 */
export function setup() {
  const folder = mkdtempSync(join(tmpdir(), "youknow-profiles-"));
  const clock = fakes.fakeClock(fakes.snapshot.head.time);
  const vault = fakeVault();
  const agreed = new Map<string, string>();
  /** The journal has no list yet, see the notes in the specification. */
  const operationIds = new Set<string>();
  let orders = 0;
  let roundStart = fakes.snapshot.round.start;

  const world = {
    clock,
    vault,
    /** What happened outside, in its order. */
    events: [] as string[],
    /** Runs while the owner looks at the window. */
    decide: async (): Promise<Result<void>> => ok(undefined),
    /** Runs while the CLI signs. */
    whileSigning: async () => {},
    /** The market has the signature. It pays, and its answer is lost. */
    submit: async (): Promise<Result<PaymentReport>> => {
      world.pay();
      return refuse("pending_verification");
    },
    paid: undefined as Partial<PaymentEvidence> | undefined,
    pay: () => {
      const amount = fakes.snapshot.entry.price;
      world.paid = {
        authorization: { state: "transferred", txHash, to: fakes.market, amount },
        isAccounted: true,
        purchase: { state: "bought", txHash },
      };
    },
    isChainDown: false,
    accounts: [address, otherAddress],
    hasCode: false,
    policies: ok(undefined) as Result<void>,
    /** Runs while Coinbase is asked for the policies. */
    whileVerifying: async () => {},
    bindings: ok(undefined) as Result<void>,
    spending: ok("clear") as Result<"clear" | "unexplained">,
    spans: [] as { from: bigint; until: bigint }[],
    isStorageBroken: false,
  };

  const snapshot = (): PurchaseSnapshot => ({
    ...fakes.snapshot,
    head: { ...fakes.snapshot.head, time: clock.now() },
    round: { ...fakes.snapshot.round, start: roundStart, end: roundStart + 3300n },
    buyer: address,
    hasBought: world.paid?.purchase?.state === "bought",
  });
  const { seller, commitHash } = fakes.snapshot.entry;
  const whenUp = <Value>(read: () => Value): Result<Value> =>
    world.isChainDown ? refuse("chain_unavailable") : ok(read());
  const chain: Pick<ChainReader, "purchaseSnapshot" | "paymentEvidence" | "head" | "hasCode"> = {
    head: async () => whenUp(() => snapshot().head),
    hasCode: async () => whenUp(() => world.hasCode),
    purchaseSnapshot: async ({ nonce }) => whenUp(() => ({ ...snapshot(), nonce })),
    paymentEvidence: async (question, at) =>
      whenUp(() => ({
        ...question,
        usdc: fakes.usdc,
        head: snapshot().head,
        isSafe: at === "safe",
        authorization: { state: "unused" },
        recorded: { seller, commitHash },
        isAccounted: false,
        purchase: { state: "not_bought" },
        returnedIn: undefined,
        ...world.paid,
      })),
  };

  const quote = (): Quote => {
    orders += 1;
    const validBefore = latestValidBefore(clock.now(), roundStart);
    const { typedData } = fakes.quote as { typedData: { message: object } };
    const nonce = `0x${String(orders).padStart(64, "0")}`;
    const changed = { from: address, nonce, validBefore: String(validBefore) };
    return {
      ...fakes.quote,
      orderId: `order-${orders}`,
      expiresAt: submitBefore(roundStart, validBefore),
      typedData: { ...typedData, message: { ...typedData.message, ...changed } },
    };
  };

  const sign = async (request: ApprovalRequest): Promise<Result<Hex>> => {
    const payload = toApprovalPayload(request);
    const known = agreed.get(request.requestId);
    agreed.delete(request.requestId);
    if (known !== JSON.stringify(payload)) return refuse("cancelled");
    world.events.push("sign");
    await world.whileSigning();
    return ok(await signWith(owner)(payload));
  };

  function startService() {
    const journal = unwrap(openJournal({ path: join(folder, "journal"), mayCreate: true, clock }));
    const store = unwrap(openProfileStore({ path: join(folder, "profiles"), clock }));
    const host = {
      readiness: async () => ok({ mode: "wallet" } as const),
      requestApproval: async (request: ApprovalRequest) => {
        world.events.push("ask");
        const decision = await world.decide();
        if (!decision.ok) return decision;
        agreed.set(request.requestId, JSON.stringify(toApprovalPayload(request)));
        return ok({ expiresAt: request.deadline });
      },
      withdrawApprovals: async ({ scope }: { scope: string }) => {
        if (scope === "profile") world.events.push("withdraw");
        agreed.clear();
        return ok(undefined);
      },
    };
    const policies = {
      resolve: async (profile: ProfileKey): Promise<Result<PolicyScope>> => {
        await world.whileVerifying();
        return world.policies.ok ? ok({ ...fakes.policyScope, profile, address }) : world.policies;
      },
    };
    const listUnresolved = async (): Promise<Result<readonly Operation[]>> => {
      const found: Operation[] = [];
      for (const id of operationIds)
        found.push(unwrap(await journal.read(id, { installationId, profileId, generation: 0 })));
      return ok(found.filter(({ state }) => mayHaveCharged(state) && state !== "verified"));
    };

    // The lifecycle stops the coordinator and the purchases, and both ask the lifecycle.
    const parts: {
      signing?: SigningCoordinator;
      purchases?: ReturnType<typeof createPurchases>;
    } = {};
    const lifecycle: ProfileLifecycle = createProfileLifecycle({
      installationId,
      profileId,
      chainId: 84_532,
      maxPrice: 50_000n,
      store: {
        load: store.load,
        save: (profile) => {
          if (world.isStorageBroken) return refuse("storage_unavailable");
          world.events.push(`save ${profile.state}`);
          return store.save(profile);
        },
      },
      host: {
        ...host,
        credentialState: vault.credentialState,
        importCredentials: vault.importCredentials,
        commitCredentials: vault.commitCredentials,
        removeBindings: async () => world.bindings,
        eraseCredentials: (key) => {
          world.events.push("erase");
          return vault.eraseCredentials(key);
        },
      },
      provider: {
        getAccount: async (_, wanted) =>
          world.accounts.includes(wanted)
            ? ok({ address: wanted, name: "buyer" })
            : refuse("not_found"),
      },
      policies,
      chain,
      stopSigning: () => {
        parts.purchases?.stop({ profileId });
        parts.signing?.invalidate({ profileId });
      },
      endSessions: () => {
        world.events.push("end sessions");
      },
      listUnresolved,
      reviewSpending: async (_, span) => {
        world.spans.push(span);
        return world.spending;
      },
    });
    const { currentProfile, maySpend } = lifecycle;
    const signing = createSigningCoordinator({
      host,
      provider: { signPayment: sign, signOpening: sign },
      policies,
      chain,
      validator: orderValidator,
      currentProfile,
      maySpend,
      clock,
    });
    const purchases = createPurchases({
      rules: { get_rules: async () => ok({}) as never },
      market: {
        readListing: async () => ok(fakes.listing),
        prepareBuy: async () => ok({ state: "sign", quote: quote() }),
        submitBuy: async () => {
          world.events.push("submit");
          return world.submit();
        },
      },
      chain,
      signer: signing,
      journal: {
        ...journal,
        reserve: async (request) => {
          const reserved = await journal.reserve(request);
          if (reserved.ok) operationIds.add(reserved.value.operation.operationId);
          return reserved;
        },
      },
      host,
      currentProfile,
      clock,
      wait: async (seconds, signal) => {
        if (!signal.aborted) clock.advance(BigInt(seconds));
      },
    });
    parts.signing = signing;
    parts.purchases = purchases;
    return { journal, store, lifecycle, purchases };
  }

  let service = startService();
  const closeFiles = () => {
    service.journal.close();
    service.store.close();
  };
  onTestFinished(async () => {
    await service.purchases.close();
    closeFiles();
    rmSync(folder, { recursive: true });
  });

  const generation = () => service.lifecycle.view().generation;
  const key = (): ProfileKey => ({ installationId, profileId, generation: generation() });
  const caller = (): BoundCaller => ({
    connectionId: fakes.connectionId,
    client: "codex",
    profile: key(),
  });
  return {
    world,
    generation,
    key,
    wallet: () => service.lifecycle,
    /** The import and the choice of the address. Payments still wait. */
    connect: async () => {
      unwrap(await service.lifecycle.importCredentials());
      return service.lifecycle.confirmAddress(generation(), address);
    },
    /** Until old signatures have ended, and a round that can be bought. */
    waitOut: () => {
      clock.advance(HOLD);
      roundStart = clock.now() + 100n;
    },
    maySpend: () => service.lifecycle.maySpend(key()),
    /** Buys and waits for the end of everything in the background. */
    buy: async () => {
      const input = { entry: fakes.entry, maxPrice: "50000" };
      const bought = await service.purchases.buy_forecast(caller(), input, never);
      await service.purchases.idle();
      return bought;
    },
    status: async (operationId: string) =>
      unwrap(await service.purchases.get_purchase_status(caller(), { operationId }, never)),
    /** Whatever was in memory is lost. */
    restart: async () => {
      closeFiles();
      service = startService();
      unwrap(await service.purchases.resume());
      await service.purchases.idle();
      return service.lifecycle.start();
    },
  };
}
