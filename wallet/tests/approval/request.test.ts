import { openForecastMessage } from "@youknow/shared";
import { expect, it } from "vitest";
import type { CheckedOpening } from "#/contracts/service";
import { orderValidator } from "#/security/order-validator";
import { toTypedData } from "#/security/typed-data";
import { toOpenAction, toPayAction } from "#/wallet/signing/request";
import * as fakes from "../support/fakes";
import vectors from "../vectors/approvals.json" with { type: "json" };
import { entry } from "./setup";

const nonce = `0x${"0a".repeat(32)}` as const;
const typedData = structuredClone(fakes.quote.typedData) as { message: { nonce: string } };
typedData.message.nonce = nonce;

/** The desktop host has the same file, so both sides mean the same request and the same signed data. */
it("builds the payment that the desktop host expects", () => {
  const checked = orderValidator.check({
    request: { entry, maxPrice: 50_000n },
    profile: fakes.profile,
    quote: { ...fakes.quote, typedData },
    policy: fakes.policyScope,
    chain: { ...fakes.snapshot, nonce },
  });
  if (!checked.ok) throw new Error(checked.error.code);
  expect(toPayAction(checked.value)).toEqual(vectors.requests.pay.action);
  const { address, ...signed } = vectors.calls.pay.arguments;
  expect(toTypedData(checked.value)).toEqual(signed);
  expect(checked.value.authorization.from).toBe(address);
});

it("builds the opening that the desktop host expects", () => {
  const opening = { entry, buyer: fakes.buyer, expiresAt: 1_800_000_240n };
  expect(toOpenAction(opening as unknown as CheckedOpening)).toEqual(vectors.requests.open.action);
  const message = openForecastMessage({
    chainId: entry.chainId,
    market: entry.market,
    entryId: entry.id,
    buyer: opening.buyer,
    expiresAt: Number(opening.expiresAt),
  });
  expect(message).toBe(vectors.calls.open.arguments.message);
});
