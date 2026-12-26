import { openForecastMessage } from "@youknow/shared";
import { expect, it } from "vitest";
import type { ApprovalRequest, CheckedOpening } from "#/contracts/service";
import { approvalSchema } from "#/ipc/host";
import { orderValidator } from "#/security/order-validator";
import { toTypedData } from "#/security/typed-data";
import { toApprovalPayload } from "#/wallet/signing";
import * as fakes from "../support/fakes";
import vectors from "../vectors/approvals.json" with { type: "json" };
import { caller, entry, listing } from "./setup";

const nonce = `0x${"0a".repeat(32)}` as const;
const typedData = structuredClone(fakes.quote.typedData) as { message: { nonce: string } };
typedData.message.nonce = nonce;

/** The desktop host has the same file, so both sides mean the same request and the same signed data. */
it("builds the payment that the desktop host expects", () => {
  const checked = orderValidator.check({
    request: { entry, maxPrice: 50_000n },
    profile: fakes.profile,
    quote: { ...fakes.quote, typedData },
    listing,
    policy: fakes.policyScope,
    chain: { ...fakes.snapshot, nonce },
  });
  if (!checked.ok) throw new Error(checked.error.code);
  const request: ApprovalRequest = {
    requestId: "0a".repeat(16),
    caller,
    policyRevision: "policy-1",
    deadline: 1_800_000_070n,
    action: { kind: "pay", order: checked.value },
  };
  expect(toApprovalPayload(request)).toEqual(vectors.requests.pay);
  expect(approvalSchema.safeParse(toApprovalPayload(request)).success).toBe(true);
  const unproven = { ...request, caller: { ...caller, client: null } };
  expect(() => toApprovalPayload(unproven)).toThrow("not proven");
  const { address, ...signed } = vectors.calls.pay.arguments;
  expect(toTypedData(checked.value)).toEqual(signed);
  expect(checked.value.authorization.from).toBe(address);
});

it("builds the opening that the desktop host expects", () => {
  const opening = { entry, buyer: fakes.buyer, expiresAt: 1_800_000_240n };
  const request: ApprovalRequest = {
    requestId: "0b".repeat(16),
    caller: { ...caller, client: "claude-code" },
    policyRevision: "policy-1",
    deadline: opening.expiresAt,
    action: { kind: "open", opening: opening as unknown as CheckedOpening },
  };
  expect(toApprovalPayload(request)).toEqual(vectors.requests.open);
  expect(approvalSchema.safeParse(toApprovalPayload(request)).success).toBe(true);
  const message = openForecastMessage({
    chainId: entry.chainId,
    market: entry.market,
    entryId: entry.id,
    buyer: opening.buyer,
    expiresAt: Number(opening.expiresAt),
  });
  expect(message).toBe(vectors.calls.open.arguments.message);
});
