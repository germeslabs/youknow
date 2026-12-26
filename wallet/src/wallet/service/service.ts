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
import { createProfile, type OwnProfile } from "./profile";
import { serveAgent } from "./serve-agent";

type MoneyTools = "buy_forecast" | "get_purchase_status" | "open_forecast";

/** Purchases and openings. They outlive the connection of an agent, and the journal outlives this process. */
export type Purchases = Pick<WalletService, MoneyTools> & {
  /** Called once before the first agent comes. */
  resume: () => Promise<void>;
  /** The agent is gone, so its open questions to the owner and unused approvals are void. */
  disconnected: (connectionId: string) => void;
  /** Another wallet, a lock or a deletion: every approval is void, and what is not submitted has to stop. */
  invalidated: () => void;
  close: () => void;
};

/** The parts that other tickets bring. Each gets the host and nothing privileged besides it. */
export type ServiceParts = {
  provider: (host: NativeHost) => WalletProvider;
  policies: (provider: WalletProvider) => PolicyVerifier;
  purchases: (context: {
    host: NativeHost;
    provider: WalletProvider;
    policies: PolicyVerifier;
    profile: OwnProfile;
  }) => Purchases;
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
        running?.purchases.disconnected(connectionId);
        return ok({});
      },
      invalidate: async () => {
        // Read again, whatever the reason was. Every connection has to introduce itself again.
        void running?.profile.load();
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
    running?.purchases.close();
    onEnd();
  }

  async function start(installationId: string) {
    const native = createNativeHost(channel);
    const provider = parts.provider(native);
    const policies = parts.policies(provider);
    const profile = createProfile(installationId, {
      host: native,
      provider,
      policies,
      onInvalid: () => purchases?.invalidated(),
    });
    let purchases: Purchases | undefined = undefined;
    purchases = parts.purchases({ host: native, provider, policies, profile });
    await profile.load();
    await purchases.resume();
    const service = withCurrentProfile(profile, {
      setup_wallet: ({ client }) => profile.askForSetup(client),
      get_wallet: ({ connectionId }, _, signal) => profile.describe(connectionId, signal),
      buy_forecast: purchases.buy_forecast,
      get_purchase_status: purchases.get_purchase_status,
      open_forecast: purchases.open_forecast,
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
    return { profile, purchases, openAgent };
  }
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
