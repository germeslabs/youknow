import {
  type ErrorCode,
  ok,
  type ProfileState,
  refuse,
  type Result,
  type ToolOutput,
  type View,
} from "#/contracts/public";
import type {
  BoundCaller,
  NativeHost,
  PolicyScope,
  PolicyVerifier,
  Profile,
  ProfileKey,
  WalletProvider,
} from "#/contracts/service";
import type { PayloadOf, ServiceOperations } from "#/ipc/host";

type Hex = `0x${string}`;
export type WindowAction = PayloadOf<ServiceOperations, "window_action">;

/** The first release has one profile. `src-tauri/src/settings.rs` has the same name. */
export const PROFILE_ID = "buyer";
const CHAIN_ID = 84_532;
const READ_TIMEOUT_MS = 20_000;

export type ProfileParts = {
  host: NativeHost;
  provider: WalletProvider;
  policies: PolicyVerifier;
  /** Whatever was allowed for the former state of the profile is void. */
  onInvalid: () => void;
};

/**
 * The one profile of this installation: what is connected, what the page shows and who is bound to it. It has no
 * credentials. The host keeps them and tells only which generation is there.
 */
export function createProfile(
  installationId: string,
  { host, provider, policies, onInvalid }: ProfileParts,
) {
  let state: ProfileState = "unconfigured";
  let active: { profile: ProfileKey; address: Hex } | undefined;
  let staged: ProfileKey | undefined;
  let isDamaged = false;
  let hasLeftovers = false;
  let accounts: View["accounts"] = [];
  let policy: PolicyScope | undefined;
  let isAddressFound = false;
  let balance: bigint | undefined;
  let problem: ErrorCode | undefined;
  let remaining: View["remaining"] = null;
  let setupAskedBy: View["setupAskedBy"] = null;
  /** Ends whatever was started for the former state of the profile. */
  let step = new AbortController();
  /** Changes whenever a former connection may no longer use the profile. */
  let epoch = 0;
  const bound = new WeakMap<BoundCaller, number>();

  /** Stands for the profile while no generation of it is known. */
  const unknown: ProfileKey = { installationId, profileId: PROFILE_ID, generation: 1 };
  const generation = () => (staged ?? active?.profile)?.generation ?? 0;

  function view(): View {
    return {
      generation: generation(),
      state,
      chainId: CHAIN_ID,
      address: active?.address ?? null,
      accounts,
      balance: balance === undefined ? null : String(balance),
      maxPrice: policy ? String(policy.payments.maxValue) : null,
      markets: [...(policy?.payments.markets ?? [])],
      checks: { address: isAddressFound, policy: policy !== undefined, signature: false },
      problem: problem ?? null,
      remaining,
      areKeysDamaged: isDamaged,
      hasOldKeys: hasLeftovers,
      // Without the journal nothing can have been bought.
      unresolved: [],
      setupAskedBy,
      request: null,
      isSimulated: false,
    };
  }
  /** The channel keeps the order. A host that does not take a view ends the service by itself. */
  const publish = () => void host.publishView(view());

  /** Every agent has to introduce itself again. */
  function invalidate(): void {
    epoch += 1;
    onInvalid();
  }
  function begin(next: ProfileState): AbortSignal {
    step.abort();
    step = new AbortController();
    state = next;
    problem = undefined;
    publish();
    return step.signal;
  }
  function fail(code: ErrorCode | undefined, next: ProfileState = state): void {
    state = next;
    problem = code;
    publish();
  }
  /** For work that nobody waits for. The text of an unexpected error may hold anything, so it stays here. */
  function run(work: Promise<void>): void {
    work.catch(() => fail("internal", active ? "blocked" : state));
  }
  const limited = (signal: AbortSignal) =>
    AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]);

  /** Everything known comes from the host again. */
  async function load(): Promise<void> {
    invalidate();
    active = undefined;
    staged = undefined;
    isDamaged = false;
    hasLeftovers = false;
    policy = undefined;
    isAddressFound = false;
    balance = undefined;
    accounts = [];
    // Until the host answers, it is not known whether there is a wallet, and it must not look as if there were none.
    const signal = begin("blocked");
    const stored = await host.credentialState(PROFILE_ID);
    if (signal.aborted) return;
    if (!stored.ok) {
      const { code } = stored.error;
      return fail(code, code === "delete_pending" ? code : "blocked");
    }
    ({ active, staged, isDamaged = false, hasLeftovers = false } = stored.value);
    if (active && !isDamaged) run(verify());
    else if (staged) run(readAccounts(staged));
    else if (isDamaged) fail("storage_unavailable", "blocked");
    else begin("unconfigured");
  }

  async function chooseFiles(): Promise<void> {
    const before = { state, problem };
    const signal = begin("importing");
    const imported = await host.importCredentials(PROFILE_ID);
    if (signal.aborted) return;
    if (!imported.ok) {
      const { code } = imported.error;
      // The owner closed the file picker, so everything is as it was.
      return fail(code === "cancelled" ? before.problem : code, before.state);
    }
    staged = imported.value;
    await readAccounts(staged);
  }

  async function readAccounts(profile: ProfileKey): Promise<void> {
    accounts = [];
    const signal = begin("choosing_address");
    const found = await provider.listAccounts(profile, limited(signal));
    if (signal.aborted) return;
    if (!found.ok) return fail(found.error.code);
    accounts = found.value.map(({ address, name }) => ({
      address,
      name: name?.slice(0, 100) ?? null,
    }));
    if (accounts.length === 0) return fail("not_found");
    publish();
  }

  async function choose(profile: ProfileKey, address: Hex): Promise<void> {
    const signal = begin("verifying_policy");
    const committed = await host.commitCredentials(profile, address);
    if (signal.aborted) return;
    if (!committed.ok) return fail(committed.error.code, "choosing_address");
    invalidate();
    active = { profile, address };
    staged = undefined;
    isDamaged = false;
    accounts = [];
    setupAskedBy = null;
    // The new set is active, but only the store knows whether the former one is gone.
    const stored = await host.credentialState(PROFILE_ID);
    if (signal.aborted) return;
    if (!stored.ok) return fail(stored.error.code, "blocked");
    ({ hasLeftovers = false } = stored.value);
    await verify();
  }

  async function verify(): Promise<void> {
    if (!active) return;
    policy = undefined;
    isAddressFound = false;
    balance = undefined;
    const { profile, address } = active;
    const signal = begin("verifying_policy");
    const [account, scope, money] = await Promise.all([
      provider.getAccount(profile, address, limited(signal)),
      policies.resolve(profile, address, limited(signal)),
      provider.usdcBalance(profile, address, limited(signal)),
    ]);
    if (signal.aborted) return;
    isAddressFound = account.ok && account.value.address.toLowerCase() === address.toLowerCase();
    if (money.ok) balance = money.value;
    if (scope.ok) policy = scope.value;
    // Not `ready` yet: nothing has made the test signature, so purchases stay off also with verified rules.
    const reason = !account.ok ? account.error.code : !scope.ok ? scope.error.code : undefined;
    fail(reason ?? (isAddressFound ? "isolation_unverified" : "not_found"), "blocked");
  }

  async function erase(): Promise<void> {
    const known = [active?.profile, staged].filter((one) => one !== undefined);
    // After a restart the store no longer names what it has begun to delete. It deletes the whole profile anyway.
    const profiles = known.length > 0 ? known : [unknown];
    invalidate();
    begin("delete_pending");
    for (const profile of profiles) {
      const erased = await host.eraseCredentials(profile);
      if (!erased.ok) {
        remaining = "credentials";
        return fail(erased.error.code);
      }
    }
    const unbound = await host.removeBindings(PROFILE_ID);
    if (!unbound.ok) {
      remaining = "client_entry";
      return fail(unbound.error.code);
    }
    remaining = null;
    await load();
  }

  /** Answers at once. The owner may need minutes for the rest, and the page hears of it with the next view. */
  function act({ profileId, generation: seen, action }: WindowAction): Result<{
    state: ProfileState;
  }> {
    if (profileId !== PROFILE_ID || seen !== generation()) return refuse("unbound");
    const isBusy = state === "importing" || state === "verifying_policy";
    switch (action.kind) {
      case "import":
        if (isBusy || state === "delete_pending") return refuse("cancelled");
        run(chooseFiles());
        break;
      case "choose_address": {
        // Only one that the owner has just seen in the list.
        const isListed = accounts.some(({ address }) => address === action.address);
        if (state !== "choosing_address" || !staged || !isListed) return refuse("unbound");
        run(choose(staged, action.address as Hex));
        break;
      }
      case "reconnect":
        if (isBusy) return refuse("cancelled");
        run(load());
        break;
      case "delete":
        if (!active && !staged && state !== "delete_pending" && !isDamaged)
          return refuse("wallet_not_configured");
        run(erase());
        break;
      case "disconnect":
        // It has to outlive a restart, and nothing stores it yet. The page says that it cannot be done now.
        return refuse("internal");
    }
    return ok({ state });
  }

  /** The host could not say whether there is a wallet. */
  const isUnknown = () => state === "blocked" && !active;

  return {
    load,
    act,
    /** Undefined without a chosen address. A purchase may start only while the state is `ready`. */
    current: (): (Profile & { address: Hex }) | undefined =>
      active && {
        key: active.profile,
        state,
        chainId: CHAIN_ID,
        address: active.address,
        maxPrice: policy?.payments.maxValue ?? 0n,
      },
    /** Agents may come before there is a wallet: they ask for its setup. */
    bind: (
      wanted: { installationId: string; profileId: string },
      from: Pick<BoundCaller, "connectionId" | "client">,
    ): Result<BoundCaller> => {
      if (wanted.installationId !== installationId || wanted.profileId !== PROFILE_ID)
        return refuse("unbound");
      const profile = active?.profile ?? unknown;
      const caller = { ...from, profile };
      bound.set(caller, epoch);
      return ok(caller);
    },
    isCurrent: (caller: BoundCaller) => bound.get(caller) === epoch,
    askForSetup: async (
      client: BoundCaller["client"],
    ): Promise<Result<{ state: ProfileState }>> => {
      if (!setupAskedBy || setupAskedBy.client !== client) {
        setupAskedBy = { client };
        publish();
      }
      const shown = await host.showWindow("setup");
      return shown.ok ? ok({ state }) : shown;
    },
    describe: async (
      connectionId: string,
      signal: AbortSignal,
    ): Promise<Result<ToolOutput<"get_wallet">>> => {
      if (isUnknown()) return refuse(problem ?? "storage_unavailable");
      // Not with keys that are damaged, being checked or being deleted.
      const isUsable = !isDamaged && (state === "ready" || state === "blocked");
      const wallet = isUsable ? active : undefined;
      let units: bigint | undefined;
      if (wallet) {
        const money = await provider.usdcBalance(wallet.profile, wallet.address, limited(signal));
        units = money.ok ? money.value : undefined;
        // The answer can be about a former wallet, or be missing only because this agent has cancelled.
        if (active === wallet && !signal.aborted && balance !== units) {
          balance = units;
          publish();
        }
      }
      const readiness = await host.readiness(connectionId);
      const canBuy = state === "ready" && readiness.ok && readiness.value.mode === "wallet";
      const { chainId, address, maxPrice, markets, checks } = view();
      const shown = units === undefined ? null : String(units);
      return ok({ state, chainId, address, balance: shown, canBuy, maxPrice, markets, checks });
    },
    /** Why no money can move now. The reasons beyond the state are found with each purchase. */
    whyNoMoney: (): ErrorCode => {
      if (isUnknown()) return problem ?? "storage_unavailable";
      switch (state) {
        case "blocked":
          return problem ?? "isolation_unverified";
        case "ready":
          return "isolation_unverified";
        case "disabled":
          return "wallet_disabled";
        case "delete_pending":
          return "delete_pending";
        case "unconfigured":
        case "importing":
        case "choosing_address":
        case "verifying_policy":
          return active ? "policy_unverified" : "wallet_not_configured";
      }
    },
  };
}
export type OwnProfile = ReturnType<typeof createProfile>;
