import {
  canMoveProfile,
  type ErrorCode,
  ok,
  type ProfileState,
  refuse,
  type Result,
  type View,
} from "#/contracts/public";
import {
  type ChainReader,
  latestValidBefore,
  type NativeHost,
  type Operation,
  type PolicyVerifier,
  type Profile,
  type ProfileKey,
  type WalletProvider,
} from "#/contracts/service";
import type { WalletChainReader } from "#/wallet/blockchain/chain-reader";
import type { ProfileStore, SavedProfile } from "#/wallet/storage/profiles";

type Hex = `0x${string}`;
type ReadyProfile = Profile & { address: Hex };

/** The clocks of two nodes can differ by this much, see `chain-reader.ts`. */
const NODE_DISTANCE_SECONDS = 30n;

/** A wallet that is off, and the payments that can still be charged or need a person. */
export type Stopped = { state: ProfileState; unresolved: readonly Operation[] };

/**
 * What the last deletion could not remove, so that the window can say what to do. `credentials` are the keys for which the
 * store did not confirm that they are gone, also when it could not be asked. A `client_entry` that the owner has changed has
 * to be deleted by hand in the settings of the agent client. Unknown after a restart, until the next try.
 */
export type Remaining = NonNullable<View["remaining"]>;

export type ProfileLifecycle = {
  /** After a start of the service. Never switches a disabled or half-deleted wallet on. */
  start: () => Promise<Result<ProfileState>>;
  /** The window gets it, and sends the generation back with every action. */
  view: () => {
    state: ProfileState;
    generation: number;
    address: Hex | undefined;
    remaining: Remaining | undefined;
    areKeysDamaged: boolean;
  };
  /** For the signing coordinator: the profile while it is ready, or the reason why it cannot be used. */
  currentProfile: (key: ProfileKey) => Result<ReadyProfile>;
  /**
   * Whether a new payment may start. Openings are free and do not wait. After an import `pending_verification` until old
   * signatures have ended and their payments are known, and `purchase_conflict` when a person has to look.
   */
  maySpend: (key: ProfileKey) => Promise<Result<void>>;
  /** Shown before a disconnect or a deletion: neither of them cancels a payment that was already sent. */
  unresolved: () => Promise<Result<readonly Operation[]>>;

  /** The actions of the owner in the window. `generation` is that of the view that the owner saw. */
  importCredentials: () => Promise<Result<ProfileState>>;
  confirmAddress: (generation: number, address: Hex) => Promise<Result<ProfileState>>;
  reconnect: (generation: number) => Promise<Result<ProfileState>>;
  /** Off at once and after every restart. The credentials stay in the store of the system. */
  disconnect: (generation: number) => Promise<Result<Stopped>>;
  /** Off at once, then everything is deleted. `delete_pending` when a part is left: call it again. */
  remove: (generation: number) => Promise<Result<Stopped>>;

  /** The store was locked or the user has changed. */
  suspend: () => void;
  /** Checks a suspended or blocked wallet again. Changes nothing in any other state. */
  recheck: () => Promise<Result<ProfileState>>;
};

/**
 * One profile of one installation. Every action first ends the one before it, so an answer that arrives late cannot
 * switch a wallet on that the owner has just switched off. The journal is only read: whatever happens to the wallet, the
 * record of an unfinished payment stays and holds its entry.
 */
export function createProfileLifecycle({
  installationId,
  profileId,
  chainId,
  maxPrice,
  store,
  host,
  provider,
  policies,
  chain,
  stopSigning,
  endSessions,
  listUnresolved,
  reviewSpending,
}: {
  installationId: string;
  profileId: string;
  chainId: number;
  /** The owner's limit for one purchase. */
  maxPrice: bigint;
  store: Pick<ProfileStore, "load" | "save">;
  host: Pick<
    NativeHost,
    | "credentialState"
    | "importCredentials"
    | "commitCredentials"
    | "eraseCredentials"
    | "removeBindings"
    | "withdrawApprovals"
  >;
  provider: Pick<WalletProvider, "getAccount">;
  policies: PolicyVerifier;
  chain: Pick<ChainReader, "head" | "hasCode">;
  /** Ends running purchases that sent nothing and running signatures: `stop` of W14 and `invalidate` of W12. */
  stopSigning: () => void;
  /** Every open connection has to say hello again. */
  endSessions: () => void;
  /** All operations in the journal, also of other profiles, that may have been charged and are not finished. */
  listUnresolved: () => Promise<Result<readonly Operation[]>>;
  /** From the chain alone, because the journal can be lost. */
  reviewSpending: WalletChainReader["reviewSpending"];
}): ProfileLifecycle {
  let saved: SavedProfile = {
    installationId,
    profileId,
    generation: 0,
    state: "unconfigured",
    address: undefined,
    heldSince: undefined,
  };
  let isLoaded = false;
  let state: ProfileState = "unconfigured";
  /** Why a blocked wallet is blocked. */
  let problem: ErrorCode = "policy_unverified";
  /** The credentials whose address the owner is choosing. */
  let candidate: ProfileKey | undefined;
  let remaining: Remaining | undefined;
  let areKeysDamaged = false;
  let running = new AbortController();

  const begin = (next: ProfileState): AbortSignal => {
    running.abort();
    running = new AbortController();
    state = next;
    return running.signal;
  };
  const block = (code: ErrorCode): Result<never> => {
    state = "blocked";
    problem = code;
    return refuse(code);
  };
  /** The store knows better than our record when it has begun to delete. */
  const blockStore = (code: ErrorCode): Result<never> => {
    if (code !== "delete_pending") return block(code);
    state = "delete_pending";
    return refuse(code);
  };
  const blockDamaged = (): Result<never> => {
    areKeysDamaged = true;
    return block("storage_unavailable");
  };
  const keyOf = (generation: number): ProfileKey => ({ installationId, profileId, generation });
  const save = (change: Partial<SavedProfile>): Result<void> => {
    const next = { ...saved, ...change };
    const result = store.save(next);
    if (result.ok) saved = next;
    return result;
  };
  const load = (): Result<void> => {
    if (isLoaded) return ok(undefined);
    const loaded = store.load({ installationId, profileId });
    if (!loaded.ok) return loaded;
    if (loaded.value) saved = loaded.value;
    isLoaded = true;
    return ok(undefined);
  };
  const currentGeneration = () => candidate?.generation ?? saved.generation;
  /** The window can show an older state than the one that the owner is about to change. */
  const isCurrent = (generation: number) => generation === currentGeneration();
  const isOurs = (key: ProfileKey) =>
    key.installationId === installationId && key.profileId === profileId;

  async function start(): Promise<Result<ProfileState>> {
    const loaded = load();
    if (!loaded.ok) return block(loaded.error.code);
    if (saved.state === "connected") return verify();
    const signal = begin(saved.state);
    if (saved.state !== "unconfigured") return ok(state);
    // An import that was interrupted. Its credentials exist, so the owner has to finish or delete them.
    const credentials = await host.credentialState(profileId);
    if (signal.aborted) return refuse("cancelled");
    if (!credentials.ok) return blockStore(credentials.error.code);
    const { active, staged, isDamaged } = credentials.value;
    if (isDamaged && !staged) return blockDamaged();
    candidate = staged ?? active?.profile;
    if (candidate) state = "choosing_address";
    return ok(state);
  }

  async function verify(): Promise<Result<ProfileState>> {
    const { address, generation } = saved;
    if (!address) return block("wallet_not_configured");
    const signal = begin("verifying_policy");
    const key = keyOf(generation);

    const credentials = await host.credentialState(profileId);
    if (signal.aborted) return refuse("cancelled");
    if (!credentials.ok) return blockStore(credentials.error.code);
    const { active, isDamaged } = credentials.value;
    if (isDamaged) return blockDamaged();
    areKeysDamaged = false;
    if (active?.profile.generation !== generation || !isSameHex(active.address, address))
      return block("wallet_not_configured");
    const checked = await checkAddress(key, address, signal);
    if (signal.aborted) return refuse("cancelled");
    if (!checked.ok) return block(checked.error.code);
    const scope = await policies.resolve(key, address, signal);
    if (signal.aborted) return refuse("cancelled");
    if (!scope.ok) return block(scope.error.code);
    state = "ready";
    return ok(state);
  }

  async function checkAddress(
    key: ProfileKey,
    address: Hex,
    signal: AbortSignal,
  ): Promise<Result<void>> {
    const account = await provider.getAccount(key, address, signal);
    if (!account.ok) return account;
    if (!isSameHex(account.value.address, address)) return refuse("provider_unavailable");
    const hasCode = await chain.hasCode(address);
    if (!hasCode.ok) return hasCode;
    return hasCode.value ? refuse("policy_unverified") : ok(undefined);
  }

  /** The decision is on the disk before anything native starts, and nothing of the wallet runs after it. */
  async function stop(next: "disabled" | "delete_pending"): Promise<Result<AbortSignal>> {
    const signal = begin(next);
    candidate = undefined;
    areKeysDamaged = false;
    const loaded = load();
    // Even when it cannot be saved: a disk that fails must not keep a wallet running.
    const recorded = loaded.ok ? save({ state: next }) : loaded;
    // `start` goes by the record, and it also runs after a lock. It must not bring the wallet back.
    if (loaded.ok) saved = { ...saved, state: next };
    stopSigning();
    endSessions();
    // Also ends a signer that has already started. Its late answer is dropped by the coordinator.
    const withdrawn = await host.withdrawApprovals({ scope: "profile", profileId });
    if (!recorded.ok) return recorded;
    return withdrawn.ok ? ok(signal) : withdrawn;
  }

  /** Only true when the store has confirmed the deletion and shows nothing after it. */
  async function eraseEverything(signal: AbortSignal): Promise<boolean> {
    // An import that was interrupted has a newer generation than our record. It is saved before anything is erased,
    // because a half-erased store may no longer show it.
    const before = await host.credentialState(profileId);
    // A store that is in the middle of a deletion names nothing any more, and deletes the whole profile.
    if (signal.aborted || (!before.ok && before.error.code !== "delete_pending")) return false;
    const { active, staged } = before.ok ? before.value : { active: undefined, staged: undefined };
    const newest = Math.max(
      1,
      saved.generation,
      active?.profile.generation ?? 0,
      staged?.generation ?? 0,
    );
    if (!save({ generation: newest }).ok) return false;
    // Also when the store shows nothing: only a successful answer proves that no part is left.
    const erased = await host.eraseCredentials(keyOf(newest));
    if (signal.aborted || !erased.ok) return false;
    const after = await host.credentialState(profileId);
    return after.ok && !after.value.active && !after.value.staged && !after.value.isDamaged;
  }

  async function listOurs(): Promise<Result<readonly Operation[]>> {
    const all = await listUnresolved();
    return all.ok ? ok(all.value.filter(({ profile }) => isOurs(profile))) : all;
  }

  async function describeStopped(): Promise<Result<Stopped>> {
    const unresolved = await listOurs();
    return unresolved.ok ? ok({ state, unresolved: unresolved.value }) : unresolved;
  }

  return {
    view: () => ({
      state,
      generation: currentGeneration(),
      address: saved.address,
      remaining,
      areKeysDamaged,
    }),
    unresolved: listOurs,

    start,
    recheck: async () => (state === "blocked" ? start() : ok(state)),

    currentProfile: (key) => {
      if (state !== "ready" || !saved.address) return refuse(reasonOf(state, problem));
      if (!isOurs(key) || key.generation !== saved.generation) return refuse("unbound");
      const { address } = saved;
      return ok({ key: keyOf(saved.generation), state, chainId, address, maxPrice });
    },

    maySpend: async (key) => {
      const { address, heldSince, generation } = saved;
      if (state !== "ready" || !address) return refuse(reasonOf(state, problem));
      if (!isOurs(key) || key.generation !== generation) return refuse("unbound");
      if (heldSince === undefined) return ok(undefined);
      const { signal } = running;

      const head = await chain.head();
      if (!head.ok) return head;
      const heldUntil = lastPossibleCharge(heldSince);
      if (head.value.time < heldUntil)
        return refuse("pending_verification", Number(heldUntil - head.value.time));
      const known = await listUnresolved();
      if (!known.ok) return known;
      const ofAddress = known.value.filter(({ buyer }) => isSameHex(buyer, address));
      if (ofAddress.some((operation) => operation.state === "conflict"))
        return refuse("purchase_conflict");
      if (ofAddress.length > 0) return refuse("pending_verification");
      // From before the import too: the last old signature could have been charged at any time since it was made.
      const from = heldSince - (heldUntil - heldSince);
      const spending = await reviewSpending(address, { from, until: heldUntil });
      if (!spending.ok) return spending;
      if (signal.aborted) return refuse("cancelled");
      if (spending.value === "unexplained") return refuse("purchase_conflict");
      return save({ heldSince: undefined });
    },

    importCredentials: async () => {
      // Over credentials that still work, an import has to be preceded by a deletion.
      const isAllowed = state === "blocked" ? areKeysDamaged : canMoveProfile(state, "importing");
      if (!isAllowed) return refuse(reasonOf(state, problem));
      const before = state;
      const signal = begin("importing");
      const imported = await host.importCredentials(profileId);
      if (signal.aborted) return refuse("cancelled");
      if (!imported.ok) {
        // The owner has closed the file picker, for example.
        state = before;
        return imported;
      }
      areKeysDamaged = false;
      candidate = imported.value;
      state = "choosing_address";
      return ok(state);
    },

    reconnect: async (generation) => {
      if (!isCurrent(generation)) return refuse("cancelled");
      // "Check again" in the window. The address is known, so only the checks are repeated.
      if (state === "blocked") return start();
      if (state !== "disabled") return refuse(reasonOf(state, problem));
      // The disk still says disabled until the owner has confirmed the address.
      const signal = begin("choosing_address");
      const credentials = await host.credentialState(profileId);
      if (signal.aborted) return refuse("cancelled");
      // The record stays disabled. From here the owner can import again.
      if (credentials.ok && credentials.value.isDamaged) return blockDamaged();
      const found = credentials.ok
        ? (credentials.value.active?.profile ?? credentials.value.staged)
        : undefined;
      if (!found) {
        state = "disabled";
        return credentials.ok ? refuse("wallet_not_configured") : credentials;
      }
      candidate = found;
      return ok(state);
    },

    confirmAddress: async (generation, address) => {
      if (!isCurrent(generation)) return refuse("cancelled");
      const key = candidate;
      if (state !== "choosing_address" || !key || !isOurs(key))
        return refuse(reasonOf(state, problem));
      const signal = begin("choosing_address");
      const checked = await checkAddress(key, address, signal);
      if (signal.aborted) return refuse("cancelled");
      if (!checked.ok) return checked;
      const head = await chain.head();
      if (signal.aborted) return refuse("cancelled");
      if (!head.ok) return head;
      const credentials = await host.credentialState(profileId);
      if (signal.aborted) return refuse("cancelled");
      if (!credentials.ok) return credentials;
      const { active } = credentials.value;
      // After a reconnect, or when only our own record failed, the store has them as active already.
      if (active?.profile.generation !== key.generation || !isSameHex(active.address, address)) {
        const committed = await host.commitCredentials(key, address);
        if (signal.aborted) return refuse("cancelled");
        if (!committed.ok) return committed;
      }

      const isSameWallet =
        saved.generation === key.generation &&
        saved.address !== undefined &&
        isSameHex(saved.address, address);
      const recorded = save({
        state: "connected",
        generation: key.generation,
        address: address.toLowerCase() as Hex,
        // Another computer or an earlier installation can have signed with imported credentials, and we cannot know.
        heldSince: isSameWallet ? saved.heldSince : head.value.time,
      });
      if (!recorded.ok) return recorded;
      candidate = undefined;
      return verify();
    },

    disconnect: async (generation) => {
      if (!isCurrent(generation)) return refuse("cancelled");
      if (state !== "disabled" && !canMoveProfile(state, "disabled"))
        return refuse(reasonOf(state, problem));
      const stopped = await stop("disabled");
      return stopped.ok ? describeStopped() : stopped;
    },

    remove: async (generation) => {
      if (!isCurrent(generation)) return refuse("cancelled");
      if (state !== "delete_pending" && !canMoveProfile(state, "delete_pending"))
        return refuse(reasonOf(state, problem));
      const stopped = await stop("delete_pending");
      // Without a record of the deletion nothing is erased: a restart would not know that it has to be finished.
      if (!stopped.ok)
        return refuse(
          stopped.error.code === "storage_unavailable" ? "storage_unavailable" : "delete_pending",
        );
      const signal = stopped.value;
      remaining = undefined;

      // First, and whatever happens to the keys: without a working store they may never be deleted, and the agents of the
      // owner must not keep the wallet because of that.
      const unbound = await host.removeBindings(profileId);
      if (signal.aborted) return refuse("delete_pending");
      const areErased = await eraseEverything(signal);
      if (signal.aborted) return refuse("delete_pending");
      if (!areErased || !unbound.ok) {
        remaining = unbound.ok
          ? "credentials"
          : areErased
            ? "client_entry"
            : "credentials_and_client_entry";
        return refuse("delete_pending");
      }
      // The generation stays, so that nothing made for the deleted wallet fits a later one.
      const recorded = save({ state: "unconfigured", address: undefined, heldSince: undefined });
      if (!recorded.ok) return refuse("delete_pending");
      state = "unconfigured";
      return describeStopped();
    },

    suspend: () => {
      stopSigning();
      if (state === "ready" || state === "verifying_policy") {
        begin("blocked");
        problem = "wallet_locked";
      }
    },
  };
}

/** Block time after which no signature made at `since` or before can be charged. */
const lastPossibleCharge = (since: bigint) => {
  const madeAt = since + NODE_DISTANCE_SECONDS;
  // A round that is far away, so that only the longest life of a signature counts.
  return latestValidBefore(madeAt, madeAt * 2n);
};

function reasonOf(state: ProfileState, problem: ErrorCode): ErrorCode {
  switch (state) {
    case "disabled":
      return "wallet_disabled";
    case "delete_pending":
      return "delete_pending";
    case "verifying_policy":
      return "policy_unverified";
    case "blocked":
      return problem;
    case "ready":
      return "cancelled";
    case "unconfigured":
    case "importing":
    case "choosing_address":
      return "wallet_not_configured";
  }
}

const isSameHex = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
