import { describe, expect, it, vi } from "vitest";
import { ok, refuse } from "#/contracts/public";
import type { ApprovalRequest, CheckedOpening } from "#/contracts/service";
import type { HostChannel } from "#/ipc/host";
import { createNativeHost } from "#/wallet/service/native-host";
import { buyer, connectionId, market, profileKey } from "#test/fakes";

const request: ApprovalRequest = {
  requestId: "0b".repeat(16),
  caller: { connectionId, client: "codex", profile: profileKey },
  policyRevision: "1",
  deadline: 1_800_000_060n,
  action: {
    kind: "open",
    opening: {
      entry: { chainId: 84_532, market, id: 7n },
      buyer,
      message: "",
      expiresAt: 1_800_000_060n,
    } as unknown as CheckedOpening,
  },
};
function hostWith(answer: unknown) {
  const call = vi.fn(async (_op: string, _payload: unknown) => answer);
  const host = createNativeHost({ call } as unknown as HostChannel);
  return { host, call, ops: () => call.mock.calls.map(([op]) => op) };
}
const never = new Promise(() => {});

describe("an approval", () => {
  it("comes back with its last second", async () => {
    const { host, ops } = hostWith(ok({ expiresAt: 1_800_000_050 }));
    const answer = await host.requestApproval(request, new AbortController().signal);
    expect(answer).toEqual(ok({ expiresAt: 1_800_000_050n }));
    expect(ops()).toEqual(["request_approval"]);
  });

  it("is withdrawn at once when the agent cancels", async () => {
    const { host, ops } = hostWith(never);
    const controller = new AbortController();
    const answer = host.requestApproval(request, controller.signal);
    controller.abort();
    expect(await answer).toEqual(refuse("cancelled"));
    expect(ops()).toEqual(["request_approval", "withdraw_approvals"]);
  });

  it("is withdrawn after a silence", async () => {
    const { host, ops } = hostWith(refuse("service_unavailable"));
    await host.requestApproval(request, new AbortController().signal);
    expect(ops()).toEqual(["request_approval", "withdraw_approvals"]);
  });

  it("is not asked for an unproven program", async () => {
    const { host, call } = hostWith(ok({}));
    const unproven = { ...request, caller: { ...request.caller, client: null } };
    const signal = new AbortController().signal;
    expect(await host.requestApproval(unproven, signal)).toEqual(refuse("unbound"));
    expect(await host.openCdp({ kind: "sign", request: unproven })).toEqual(refuse("unbound"));
    expect(call).not.toHaveBeenCalled();
  });
});

it("a silent CLI is closed, and is not a closed app", async () => {
  const { host, call, ops } = hostWith(ok({ cdpId: "cd".repeat(16) }));
  const opened = await host.openCdp({ kind: "read_account", profile: profileKey });
  if (!opened.ok) throw new Error(opened.error.code);
  call.mockResolvedValue(refuse("service_unavailable"));
  const answer = await opened.value.exchange({ id: 1, method: "tools/list" });
  expect(answer).toEqual(refuse("provider_unavailable"));
  expect(ops()).toEqual(["open_cdp", "cdp_exchange", "close_cdp"]);
});

it("a mistake of the service is not one of the agent", async () => {
  const { host } = hostWith(refuse("invalid_request"));
  expect(await host.credentialState("buyer")).toEqual(refuse("internal"));
  // Here it is about the files that the owner chose.
  expect(await host.importCredentials("buyer")).toEqual(refuse("invalid_request"));
});
