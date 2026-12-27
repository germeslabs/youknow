import { ok, refuse, type Result } from "#/contracts/public";
import type {
  BoundCaller,
  NativeHost,
  PolicyVerifier,
  WalletProvider,
  WalletService,
} from "#/contracts/service";
import type { Connection } from "#/ipc";
import { type HostChannel, openHostChannel } from "#/ipc/host";
import { createAgents, HELLO_TIMEOUT_MS } from "./agents";
import { createNativeHost } from "./native-host";
import { createProfile, type LastCheck, type OwnProfile } from "./profile";
import type { ProfileLifecycle } from "./profile-lifecycle";
import { serveAgent } from "./serve-agent";

type MoneyTools = "buy_forecast" | "get_purchase_status" | "open_forecast";

export type WalletContext = {
  installationId: string;
  host: NativeHost;
  provider: WalletProvider;
  policies: PolicyVerifier;
  /** Every agent has to introduce itself again. */
  endSessions: () => void;
  /** The list of payments that may be charged can have changed. */
  paymentsChanged: () => void;
};

/**
 * The wallet with its purchases and openings. They outlive the connection of an agent, and the journal outlives this
 * process.
 */
export type Wallet = Pick<WalletService, MoneyTools> & {
  lifecycle: ProfileLifecycle;
  /** Called once before the first agent comes. */
  resume: () => Promise<void>;
  /** The agent is gone, so its open questions to the owner and unused approvals are void. */
  disconnected: (connectionId: string) => void;
  close: () => void;
};

/** `parts.ts` has the real ones. Each gets the host and nothing privileged besides it. */
export type ServiceParts = {
  provider: (host: NativeHost) => WalletProvider;
  policies: (provider: WalletProvider) => PolicyVerifier;
  wallet: (context: WalletContext) => Wallet;
};

/** Runs the wallet service on its channel to the native host. `onEnd` has to end the process. */
export function startService(host: Connection, parts: ServiceParts, onEnd: () => void): void {
  let running: Awaited<ReturnType<typeof start>> | undefined;
  const done = async () => ok({});

  const channel: HostChannel = openHostChannel(
    host,
    {
      start: async ({ installationId }) => {
        running = await start(installationId);
        return ok({});
      },
      agent_opened: async ({ connectionId, client }) => {
        running?.openAgent(connectionId, client);
        return ok({});
      },
      agent_message: async ({ connectionId, message }) => {
        agents.receive(connectionId, message);
        return ok({});
      },
      agent_closed: async ({ connectionId }) => {
        agents.closed(connectionId);
        running?.wallet.disconnected(connectionId);
        return ok({});
      },
      invalidate: async () => {
        // Whatever the reason was: purchases of which nothing was sent and signatures end, and all is read again.
        running?.profile.invalidate();
        return done();
      },
      window_action: async (action) =>
        running ? running.profile.act(action) : refuse("service_unavailable"),
      stop: async () => {
        // The answer goes out first.
        setImmediate(end);
        return done();
      },
    },
    () => end(),
  );
  const agents = createAgents(channel);

  let hasEnded = false;
  function end(): void {
    if (hasEnded) return;
    hasEnded = true;
    running?.wallet.close();
    onEnd();
  }

  async function start(installationId: string) {
    const native = createNativeHost(channel);
    const provider = parts.provider(native);
    const { policies, checked } = rememberCheck(parts.policies(provider));
    const wallet = parts.wallet({
      installationId,
      host: native,
      provider,
      policies,
      endSessions: () => profile.endSessions(),
      paymentsChanged: () => void profile.readPayments(),
    });
    const { lifecycle } = wallet;
    const profile = createProfile(installationId, {
      host: native,
      provider,
      lifecycle,
      checked,
    });
    await wallet.resume();
    await profile.readPayments();
    // Coinbase may need seconds. Nobody waits for it, and until then the wallet is not ready.
    void profile.load();
    const service = withCurrentProfile(profile, {
      setup_wallet: ({ client }) => profile.askForSetup(client),
      get_wallet: ({ connectionId }, _, signal) => profile.describe(connectionId, signal),
      buy_forecast: wallet.buy_forecast,
      get_purchase_status: wallet.get_purchase_status,
      open_forecast: wallet.open_forecast,
    });

    const openAgent = (connectionId: string, client: BoundCaller["client"]) => {
      const connection = agents.open(connectionId);
      const timer = setTimeout(() => connection.close(), HELLO_TIMEOUT_MS);
      serveAgent(connection, {
        bind: async (wanted) => {
          const caller = profile.bind(wanted, { connectionId, client });
          if (caller.ok) clearTimeout(timer);
          return caller;
        },
        service,
      });
    };
    return { profile, wallet, openAgent };
  }
}

/**
 * Keeps the result of the last check, only to show it: whoever is about to sign still reads the rules again. They are read
 * only for an address that was found.
 */
function rememberCheck(verifier: PolicyVerifier): { policies: PolicyVerifier; checked: LastCheck } {
  let last: ReturnType<LastCheck["read"]>;
  return {
    policies: {
      resolve: async (profile, address, signal) => {
        const answer = await verifier.resolve(profile, address, signal);
        // An aborted check has seen nothing.
        if (!signal.aborted)
          last = { profile, address, scope: answer.ok ? answer.value : undefined };
        return answer;
      },
    },
    checked: {
      read: () => last,
      forget: () => {
        last = undefined;
      },
    },
  };
}

/** After a change of the profile an agent has to introduce itself again, and no answer is about another wallet. */
function withCurrentProfile(profile: OwnProfile, service: WalletService): WalletService {
  const guard =
    <Input, Output>(
      tool: (caller: BoundCaller, input: Input, signal: AbortSignal) => Promise<Result<Output>>,
      /** The number of a purchase is given also then: without it the agent could not ask about the payment. */
      mustAnswer = false,
    ) =>
    async (caller: BoundCaller, input: Input, signal: AbortSignal): Promise<Result<Output>> => {
      if (!profile.isCurrent(caller)) return refuse("unbound");
      const answer = await tool(caller, input, signal);
      return mustAnswer || profile.isCurrent(caller) ? answer : refuse("unbound");
    };
  return {
    setup_wallet: guard(service.setup_wallet),
    get_wallet: guard(service.get_wallet),
    buy_forecast: guard(service.buy_forecast, true),
    get_purchase_status: guard(service.get_purchase_status),
    open_forecast: guard(service.open_forecast),
  };
}
