import {
  canMoveProfile,
  type ErrorCode,
  formatReference,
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
  Operation,
  PolicyScope,
  ProfileKey,
  WalletProvider,
} from "#/contracts/service";
import type { PayloadOf, ServiceOperations } from "#/ipc/host";
import { isSameHex } from "#/security/hex";
import { BASE_SEPOLIA } from "#/security/network";
import type { ProfileLifecycle } from "./profile-lifecycle";

type Hex = `0x${string}`;
export type WindowAction = PayloadOf<ServiceOperations, "window_action">;

/** The first release has one profile. `src-tauri/src/settings.rs` has the same name. */
export const PROFILE_ID = "buyer";
const READ_TIMEOUT_MS = 20_000;
/** The page takes no more. */
const MAX_PAYMENTS = 100;

export type ProfileParts = {
  host: NativeHost;
  provider: Pick<WalletProvider, "listAccounts" | "usdcBalance">;
  /** Decides everything about the wallet. This file only shows it. */
  lifecycle: ProfileLifecycle;
  /** The last check of the wallet. */
  checked: LastCheck;
};

export type LastCheck = {
  /** Undefined while the address is not found. Without a scope its rules are not verified. */
  read: () => { profile: ProfileKey; address: Hex; scope: PolicyScope | undefined } | undefined;
  forget: () => void;
};

function describePayment({ entry, state, payment }: Operation): NonNullable<View["unresolved"]> {
  const isOpen =
    state === "submitted" ||
    state === "queued" ||
    state === "sent" ||
    state === "pending_verification" ||
    state === "conflict";
  return isOpen && payment
    ? [{ entry: formatReference(entry), state, price: String(payment.value) }]
    : [];
}

/** What the window and the agents see of the one profile, and who is bound to it. */
export function createProfile(
  installationId: string,
  { host, provider, lifecycle, checked }: ProfileParts,
) {
  /** Shown instead of the state while a step runs, or after one has failed in a way that nobody expected. */
  let shown: ProfileState | undefined;
  let isBusy = false;
  let accounts: View["accounts"] = [];
  let balance: bigint | undefined;
  let payments: View["unresolved"] = null;
  let hasPublished = false;
  let problem: ErrorCode | undefined;
  let setupAskedBy: View["setupAskedBy"] = null;
  /** Ends the reads for the former step. */
  let step = new AbortController();
  /** Changes whenever a former connection may no longer use the profile. */
  let epoch = 0;
  const bound = new WeakMap<BoundCaller, number>();

  const stateNow = () => shown ?? lifecycle.view().state;
  const keyNow = (): ProfileKey => ({
    installationId,
    profileId: PROFILE_ID,
    // Agents may come before there is a wallet: they ask for its setup.
    generation: Math.max(1, lifecycle.view().generation),
  });

  function view(): View {
    const { generation, address, remaining, areKeysDamaged, hasOldKeys } = lifecycle.view();
    const state = stateNow();
    const last = checked.read();
    const isOurs =
      address !== undefined &&
      last?.profile.generation === generation &&
      isSameHex(last.address, address);
    const policy = isOurs ? last.scope : undefined;
    return {
      generation,
      state,
      chainId: BASE_SEPOLIA,
      address: address ?? null,
      accounts,
      balance: balance === undefined ? null : String(balance),
      maxPrice: policy ? String(policy.payments.maxValue) : null,
      markets: [...(policy?.payments.markets ?? [])],
      checks: { address: isOurs, policy: policy !== undefined, signature: state === "ready" },
      problem: problem ?? whyBlocked() ?? null,
      remaining: remaining ?? null,
      areKeysDamaged,
      hasOldKeys,
      unresolved: payments,
      setupAskedBy,
      request: null,
      isSimulated: false,
    };
  }
  /** For a wallet that was checked and still may not be used. */
  function whyBlocked(): ErrorCode | undefined {
    const { state, address } = lifecycle.view();
    if (state !== "blocked" || !address || isBusy) return undefined;
    const profile = lifecycle.currentProfile(keyNow());
    return profile.ok ? undefined : profile.error.code;
  }
  /** The channel keeps the order. A host that does not take a view ends the service by itself. */
  const publish = () => {
    hasPublished = true;
    void host.publishView(view());
  };
  const limited = (signal: AbortSignal) =>
    AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]);

  /** One step of the lifecycle and what the window needs after it. A later step takes over from an earlier one. */
  async function run(
    work: () => Promise<Result<unknown>>,
    showAs: (state: ProfileState) => ProfileState = (state) => state,
  ): Promise<void> {
    step.abort();
    step = new AbortController();
    const { signal } = step;
    isBusy = true;
    shown = undefined;
    const before = problem;
    problem = undefined;
    balance = undefined;
    checked.forget();
    // The text of an unexpected error may hold anything, so it stays here.
    const unexpected = () => {
      if (!signal.aborted) {
        shown = "blocked";
        problem = "internal";
      }
      return refuse("internal");
    };
    const done = work();
    shown = showAs(lifecycle.view().state);
    publish();
    const result = await done.then((answer) => {
      if (!signal.aborted) shown = undefined;
      return answer;
    }, unexpected);
    if (signal.aborted) return;
    isBusy = false;
    // The owner closed the file picker, so everything is as it was.
    if (!result.ok) problem = result.error.code === "cancelled" ? before : result.error.code;
    publish();
    const hasMore = await readMore(signal).catch(unexpected);
    if (hasMore && !signal.aborted) publish();
  }

  /** The owner sees them before a disconnect or a deletion. */
  async function readPayments(): Promise<void> {
    const found = await lifecycle.unresolved();
    const next = found.ok ? found.value.flatMap(describePayment).slice(0, MAX_PAYMENTS) : null;
    if (JSON.stringify(next) === JSON.stringify(payments)) return;
    payments = next;
    // At the start the first view comes after it.
    if (hasPublished) publish();
  }

  /** True when there is something new to show. */
  async function readMore(signal: AbortSignal): Promise<boolean> {
    const { state, address, areKeysDamaged } = lifecycle.view();
    if (state === "choosing_address" && accounts.length === 0) {
      const found = await provider.listAccounts(keyNow(), limited(signal));
      if (signal.aborted) return false;
      if (!found.ok) problem = found.error.code;
      else if (found.value.length === 0) problem = "not_found";
      else
        accounts = found.value.map((account) => ({
          address: account.address,
          name: account.name?.slice(0, 100) ?? null,
        }));
      return true;
    }
    if (address && !areKeysDamaged && (state === "ready" || state === "blocked")) {
      const money = await provider.usdcBalance(keyNow(), address, limited(signal));
      if (!signal.aborted && money.ok) balance = money.value;
      return true;
    }
    return false;
  }

  const load = () => {
    accounts = [];
    // Until the host answers, it is not known whether there is a wallet, and it must not look as if there were none.
    return run(lifecycle.start, (state) => (state === "unconfigured" ? "blocked" : state));
  };

  /** Answers at once. The owner may need minutes for the rest, and the page hears of it with the next view. */
  function act({ profileId, generation, action }: WindowAction): Result<{ state: ProfileState }> {
    if (profileId !== PROFILE_ID || generation !== lifecycle.view().generation)
      return refuse("unbound");
    const { state } = lifecycle.view();
    /** Also when the same step has to be finished. */
    const canEnd = (next: ProfileState) => state === next || canMoveProfile(state, next);
    switch (action.kind) {
      case "import":
        if (isBusy || !canMoveProfile(state, "importing")) return refuse("cancelled");
        accounts = [];
        void run(lifecycle.importCredentials);
        break;
      case "choose_address": {
        // Only one that the owner has just seen in the list.
        const isListed = accounts.some(({ address }) => address === action.address);
        if (isBusy || state !== "choosing_address" || !isListed) return refuse("unbound");
        void run(
          () => choose(generation, action.address as Hex),
          () => "verifying_policy",
        );
        break;
      }
      case "reconnect":
        if (isBusy) return refuse("cancelled");
        if (state === "disabled") {
          accounts = [];
          void run(() => lifecycle.reconnect(generation));
        } else void load();
        break;
      case "delete":
      case "disconnect": {
        const isDelete = action.kind === "delete";
        if (!canEnd(isDelete ? "delete_pending" : "disabled"))
          return refuse("wallet_not_configured");
        accounts = [];
        // It stops purchases and signatures before its first pause.
        void run(() => (isDelete ? lifecycle.remove : lifecycle.disconnect)(generation));
        break;
      }
    }
    return ok({ state: stateNow() });
  }

  async function choose(generation: number, address: Hex): Promise<Result<ProfileState>> {
    const chosen = await lifecycle.confirmAddress(generation, address);
    // The address can be the chosen one also when a later check has failed.
    if (lifecycle.view().state !== "choosing_address") {
      accounts = [];
      setupAskedBy = null;
      epoch += 1;
    }
    return chosen;
  }

  /** The host could not say whether there is a wallet. */
  const isUnknown = () => stateNow() === "blocked" && !lifecycle.view().address;

  return {
    load,
    act,
    readPayments,
    /** The store was locked, or the user or the wallet has changed. Nothing that was agreed before counts. */
    invalidate: (): void => {
      lifecycle.suspend();
      epoch += 1;
      // A deletion that is running must come to its end.
      if (lifecycle.view().state !== "delete_pending") void load();
    },
    endSessions: () => {
      epoch += 1;
    },
    bind: (
      wanted: { installationId: string; profileId: string },
      from: Pick<BoundCaller, "connectionId" | "client">,
    ): Result<BoundCaller> => {
      if (wanted.installationId !== installationId || wanted.profileId !== PROFILE_ID)
        return refuse("unbound");
      const caller = { ...from, profile: keyNow() };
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
      const window = await host.showWindow("setup");
      return window.ok ? ok({ state: stateNow() }) : window;
    },
    describe: async (
      connectionId: string,
      signal: AbortSignal,
    ): Promise<Result<ToolOutput<"get_wallet">>> => {
      if (isUnknown()) return refuse(problem ?? "storage_unavailable");
      // Not with keys that are being checked or deleted, or are damaged.
      const wallet = lifecycle.view();
      const isUsable =
        !isBusy &&
        !wallet.areKeysDamaged &&
        (wallet.state === "ready" || wallet.state === "blocked");
      let units: bigint | undefined;
      if (wallet.address && isUsable) {
        const money = await provider.usdcBalance(keyNow(), wallet.address, limited(signal));
        units = money.ok ? money.value : undefined;
        const now = lifecycle.view();
        const isSame =
          now.generation === wallet.generation &&
          now.address === wallet.address &&
          now.state === wallet.state;
        // The answer can be about a former wallet, or be missing only because this agent has cancelled.
        if (isSame && !signal.aborted && balance !== units) {
          balance = units;
          publish();
        }
      }
      const readiness = await host.readiness(connectionId);
      const { state, chainId, address, maxPrice, markets, checks } = view();
      const canBuy = state === "ready" && readiness.ok && readiness.value.mode === "wallet";
      const shownUnits = units === undefined ? null : String(units);
      return ok({
        state,
        chainId,
        address,
        balance: shownUnits,
        canBuy,
        maxPrice,
        markets,
        checks,
      });
    },
  };
}
export type OwnProfile = ReturnType<typeof createProfile>;
