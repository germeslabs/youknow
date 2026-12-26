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

export type ProfileParts = { host: NativeHost; provider: WalletProvider; policies: PolicyVerifier };

/**
 * The one profile of this installation: what is connected, what the page shows and who is bound to it. It has no
 * credentials. The host keeps them and tells only which generation is there.
 */
export function createProfile(installationId: string, { host, provider, policies }: ProfileParts) {
  let state: ProfileState = "unconfigured";
  let active: { profile: ProfileKey; address: Hex } | undefined;
  let staged: ProfileKey | undefined;
  let accounts: View["accounts"] = [];
  let policy: PolicyScope | undefined;
  let balance: bigint | undefined;
  let problem: ErrorCode | undefined;
  let setupAskedBy: View["setupAskedBy"] = null;
  /** Ends whatever was started for the former state of the profile. */
  let step = new AbortController();
  /** Changes whenever a former connection may no longer use the profile. */
  let epoch = 0;
  const bound = new WeakMap<BoundCaller, number>();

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
      checks: { address: policy !== undefined, policy: policy !== undefined, signature: false },
      problem: problem ?? null,
      setupAskedBy,
      request: null,
      isSimulated: false,
    };
  }
  /** The channel keeps the order. A host that does not take a view ends the service by itself. */
  const publish = () => void host.publishView(view());

  function begin(next: ProfileState): AbortSignal {
    step.abort();
    step = new AbortController();
    state = next;
    problem = undefined;
    publish();
    return step.signal;
  }
  function fail(code: ErrorCode, next: ProfileState = state): void {
    state = next;
    // The owner closed the file picker. That is no news to them.
    problem = code === "cancelled" ? undefined : code;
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
    epoch += 1;
    active = undefined;
    staged = undefined;
    policy = undefined;
    balance = undefined;
    accounts = [];
    const signal = begin("unconfigured");
    const stored = await host.credentialState(PROFILE_ID);
    if (signal.aborted) return;
    // Whether there is a wallet is not known, and it must not look as if there were none.
    if (!stored.ok) return fail(stored.error.code, "blocked");
    ({ active, staged } = stored.value);
    if (active) run(verify());
    else if (staged) run(readAccounts(staged));
    else publish();
  }

  async function chooseFiles(): Promise<void> {
    const before = state;
    const signal = begin("importing");
    const imported = await host.importCredentials(PROFILE_ID);
    if (signal.aborted) return;
    if (!imported.ok) return fail(imported.error.code, before);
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
    epoch += 1;
    active = { profile, address };
    staged = undefined;
    accounts = [];
    setupAskedBy = null;
    await verify();
  }

  async function verify(): Promise<void> {
    if (!active) return;
    policy = undefined;
    balance = undefined;
    const { profile, address } = active;
    const signal = begin("verifying_policy");
    const [scope, money] = await Promise.all([
      policies.resolve(profile, address, limited(signal)),
      provider.usdcBalance(profile, address, limited(signal)),
    ]);
    if (signal.aborted) return;
    if (money.ok) balance = money.value;
    if (scope.ok) policy = scope.value;
    // Not `ready` yet: nothing has made the test signature, so purchases stay off also with verified rules.
    fail(scope.ok ? "isolation_unverified" : scope.error.code, "blocked");
  }

  async function erase(): Promise<void> {
    const profiles = [active?.profile, staged].filter((one) => one !== undefined);
    epoch += 1;
    begin("delete_pending");
    for (const profile of profiles) {
      const erased = await host.eraseCredentials(profile);
      if (!erased.ok) return fail(erased.error.code);
    }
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
        if (!active && !staged) return refuse("wallet_not_configured");
        run(erase());
        break;
      case "disconnect":
        // It has to outlive a restart, and nothing stores it yet. Until then the page has no such button.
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
      const profile = active?.profile ?? { installationId, profileId: PROFILE_ID, generation: 1 };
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
      if (active && state !== "verifying_policy") {
        const { profile, address } = active;
        const money = await provider.usdcBalance(profile, address, limited(signal));
        balance = money.ok ? money.value : undefined;
      }
      const readiness = await host.readiness(connectionId);
      const { chainId, address, balance: units, maxPrice, markets, checks } = view();
      const canBuy = state === "ready" && readiness.ok && readiness.value.mode === "wallet";
      return ok({ state, chainId, address, balance: units, canBuy, maxPrice, markets, checks });
    },
    /** Why no money can move now. The reasons beyond the state are found with each purchase. */
    whyNoMoney: (): ErrorCode => {
      if (isUnknown()) return problem ?? "storage_unavailable";
      switch (state) {
        case "ready":
        case "blocked":
          return "isolation_unverified";
        case "disabled":
          return "wallet_disabled";
        case "delete_pending":
          return "delete_pending";
        case "unconfigured":
        case "importing":
        case "choosing_address":
        case "verifying_policy":
          return "wallet_not_configured";
      }
    },
  };
}
export type OwnProfile = ReturnType<typeof createProfile>;
