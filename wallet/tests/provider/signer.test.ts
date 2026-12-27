import { describe, expect, it } from "vitest";
import { refuse } from "#/contracts/public";
import type {
  ApprovalRequest,
  CheckedOpening,
  CheckedOrder,
  ProfileKey,
} from "#/contracts/service";
import { createSigner } from "#/wallet/providers/coinbase";
import approvals from "../vectors/approvals.json";
import { type Fault, signal, stubSigner } from "./stub";

/** The requests of the native host and the only call that it lets through for each. */
const { pay, open } = approvals.requests;
const head = (request: typeof pay | typeof open) => ({
  requestId: request.requestId,
  caller: {
    ...request.caller,
    client: "codex" as const,
    profile: request.caller.profile as ProfileKey,
  },
  policyRevision: request.policyRevision,
  deadline: BigInt(request.deadline),
});
const { from } = pay.action.authorization;
const payment = {
  ...head(pay),
  action: { kind: "pay", order: { authorization: { from } } as unknown as CheckedOrder },
} as ApprovalRequest<"pay">;
const opening = {
  ...head(open),
  action: {
    kind: "open",
    opening: {
      buyer: open.action.buyer,
      message: approvals.calls.open.arguments.message,
    } as unknown as CheckedOpening,
  },
} as ApprovalRequest<"open">;

const signature = `0x${"51".repeat(64)}1b`;
const toTypedData = () => {
  const { address: _, ...typedData } = approvals.calls.pay.arguments;
  return typedData;
};
const sentCalls = (sent: readonly Record<string, unknown>[]) =>
  sent.filter(({ method }) => method === "tools/call").map(({ params }) => params);
const callOf = ({ tool, arguments: input }: { tool: string; arguments: object }) => ({
  name: tool,
  arguments: input,
});

describe("one signature", () => {
  it("makes exactly the call that the host expects", async () => {
    const paid = stubSigner(toTypedData, { signature });
    expect(await paid.signer.signPayment(payment, signal)).toEqual({ ok: true, value: signature });
    expect(sentCalls(paid.host.sent)).toEqual([callOf(approvals.calls.pay)]);

    const opened = stubSigner(toTypedData, { signature });
    expect(await opened.signer.signOpening(opening, signal)).toEqual({
      ok: true,
      value: signature,
    });
    expect(sentCalls(opened.host.sent)).toEqual([callOf(approvals.calls.open)]);

    await Promise.all([paid.host.stopped(), opened.host.stopped()]);
    expect(paid.reports).toMatchObject([{ operation: "signPayment", outcome: "ok" }]);
    expect(JSON.stringify([paid.reports, opened.reports])).not.toContain(signature);
  });

  it("gives the host the whole request and asks for nothing when it is refused", async () => {
    const asked: unknown[] = [];
    const openCdp = async (purpose: unknown) => {
      asked.push(purpose);
      return refuse("order_mismatch");
    };
    const signer = createSigner({ host: { openCdp }, toTypedData });
    expect(await signer.signPayment(payment, signal)).toEqual(refuse("order_mismatch"));
    expect(asked).toEqual([{ kind: "sign", request: payment }]);
  });
});

describe("no signature", () => {
  const tool = approvals.calls.pay.tool;
  it.each<[string, Fault, Parameters<typeof refuse>[0]]>([
    [
      "a policy refuses",
      { kind: "error", text: "HTTP 403: policy_violation — no" },
      "policy_denied",
    ],
    [
      "the key may not sign",
      { kind: "error", text: "HTTP 401: unauthorized — no" },
      "policy_unverified",
    ],
    [
      "a text only names a policy",
      { kind: "error", text: "HTTP 400: bad — policy_violation" },
      "provider_unavailable",
    ],
    ["the process ends", { kind: "exit", code: 1 }, "provider_unavailable"],
    ["Coinbase is limited", { kind: "error", text: "HTTP 429: slow" }, "rate_limited"],
  ])("when %s, and no second try", async (_, fault, code) => {
    const { signer, host } = stubSigner(toTypedData, { signature, faults: { [tool]: fault } });
    expect(await signer.signPayment(payment, signal)).toEqual(refuse(code));
    expect(sentCalls(host.sent)).toHaveLength(1);
    await host.stopped();
  });

  it.each([undefined, "0x", "0x51", `${signature}00`, `0x${"zz".repeat(65)}`])(
    "from an answer like %s",
    async (wrong) => {
      const { signer } = stubSigner(toTypedData, wrong === undefined ? {} : { signature: wrong });
      expect(await signer.signPayment(payment, signal)).toEqual(refuse("provider_unavailable"));
    },
  );

  it.each(["cancelled", "consent_expired"] as const)("when the host answers %s", async (code) => {
    const signer = createSigner({
      host: {
        openCdp: async () => ({
          ok: true,
          value: { exchange: async () => refuse(code), close: () => {} },
        }),
      },
      toTypedData,
    });
    expect(await signer.signPayment(payment, signal)).toEqual(refuse(code));
  });

  it("after a cancel, and the process stops", async () => {
    const { signer, host } = stubSigner(toTypedData, { faults: { [tool]: { kind: "hang" } } });
    const owner = new AbortController();
    const answer = signer.signPayment(payment, owner.signal);
    setTimeout(() => owner.abort(), 300);
    expect(await answer).toEqual(refuse("cancelled"));
    await host.stopped();
  });
});
