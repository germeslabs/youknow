import { ok, refuse, type Result } from "#/contracts/public";
import type { CdpConnection, NativeHost, ProfileKey } from "#/contracts/service";
import type { HostChannel } from "#/ipc/host";
import { toApprovalPayload } from "../signing/request";

type Hex = `0x${string}`;

/** `NativeHost` over the private channel. The values were checked there. */
export function createNativeHost(channel: HostChannel): NativeHost {
  const call: HostChannel["call"] = async (op, payload) => {
    const answer = await channel.call(op, payload);
    // The mistake is ours, and the agent would look for it in its own arguments.
    return !answer.ok && answer.error.code === "invalid_request" && op !== "import_credentials"
      ? refuse("internal")
      : answer;
  };
  return {
    publishView: async (view) => done(await call("publish_view", { view })),
    showWindow: async (view) => done(await call("show_window", { view })),
    readiness: (connectionId) => call("readiness", { connectionId }),
    credentialState: async (profileId) =>
      map(
        await call("credential_state", { profileId }),
        ({ active, staged, isDamaged = false, hasLeftovers = false }) => ({
          active: active
            ? { profile: active.profile, address: active.address.toLowerCase() as Hex }
            : undefined,
          staged: staged ?? undefined,
          isDamaged,
          hasLeftovers,
        }),
      ),
    importCredentials: async (profileId) =>
      map(await call("import_credentials", { profileId }), ({ staged }) => staged),
    commitCredentials: async (profile, address) =>
      done(await call("commit_credentials", { profile: keyOf(profile), address })),
    eraseCredentials: async (profile) =>
      done(await call("erase_credentials", { profile: keyOf(profile) })),
    removeBindings: async (profileId) => done(await call("remove_bindings", { profileId })),
    requestApproval: async (request, signal) => {
      if (request.caller.client === null) return refuse("unbound");
      if (signal.aborted) return refuse("cancelled");
      const { requestId } = request;
      const aborted = new Promise<Result<never>>((resolve) =>
        signal.addEventListener("abort", () => resolve(refuse("cancelled")), { once: true }),
      );
      const asked = call("request_approval", toApprovalPayload(request));
      const answer = await Promise.race([asked, aborted]);
      if (answer.ok) return ok({ expiresAt: BigInt(answer.value.expiresAt) });
      // Also after a silence: the owner could agree later, and nobody would wait for it.
      void call("withdraw_approvals", { scope: "request", requestId });
      return answer;
    },
    withdrawApprovals: async (scope) => done(await call("withdraw_approvals", scope)),
    openCdp: async (purpose) => {
      if (purpose.kind === "sign" && purpose.request.caller.client === null)
        return refuse("unbound");
      const opened = await call(
        "open_cdp",
        purpose.kind === "sign"
          ? { purpose: "sign", request: toApprovalPayload(purpose.request) }
          : { purpose: "read_account", profile: keyOf(purpose.profile) },
      );
      return map(opened, ({ cdpId }) => connect(cdpId));
    },
  };

  function connect(cdpId: string): CdpConnection {
    const close = () => void call("close_cdp", { cdpId });
    return {
      exchange: async (message) => {
        const sent = { ...message, jsonrpc: "2.0" as const };
        const answer = await call("cdp_exchange", { cdpId, message: sent });
        if (answer.ok) return ok(answer.value.message ?? undefined);
        close();
        // To the agent "service_unavailable" would mean that the app is not running.
        return answer.error.code === "service_unavailable"
          ? refuse("provider_unavailable")
          : answer;
      },
      close,
    };
  }
}

/** Without fields that a caller may have added: the channel refuses them. */
const keyOf = ({ installationId, profileId, generation }: ProfileKey): ProfileKey => ({
  installationId,
  profileId,
  generation,
});
const map = <From, To>(result: Result<From>, change: (value: From) => To): Result<To> =>
  result.ok ? ok(change(result.value)) : result;
const done = (result: Result<unknown>): Result<void> => map(result, () => undefined);
