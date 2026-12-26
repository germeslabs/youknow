import { deployments, findDeployment, openForecastMessage } from "@youknow/shared";
import { validateTypedData } from "viem";
import { expect, it } from "vitest";
import { errorCodeSchema, parseReference } from "#/contracts/public";
import vectors from "../vectors/approvals.json" with { type: "json" };

/**
 * The desktop host in Rust builds the text and the typed data itself and is tested with the same file. It cannot import
 * the definitions of the market, so this test does.
 */
const { pay, open } = vectors.requests;

it("the message to open a forecast is that of the market", () => {
  const { entry, buyer, expiresAt } = open.action;
  const { chainId, market, id } = parseReference(entry);
  const message = openForecastMessage({
    chainId,
    market,
    entryId: id,
    buyer: buyer as `0x${string}`,
    expiresAt: Number(expiresAt),
  });
  expect(vectors.calls.open.arguments.message).toBe(message);
});

it("the payment is in the USDC of a known market, and its typed data is valid", () => {
  const { chainId, market } = parseReference(pay.action.entry);
  const deployment = findDeployment(deployments, chainId, market);
  expect(deployment?.usdc.toLowerCase()).toBe(pay.action.usdc);
  const { address, ...typedData } = vectors.calls.pay.arguments;
  expect(address).toBe(pay.action.authorization.from);
  expect(() => {
    validateTypedData(typedData as Parameters<typeof validateTypedData>[0]);
  }).not.toThrow();
});

it("the host uses only known error codes", () => {
  const codes = [...vectors.refusedToAsk, ...vectors.changedAfterApproval].map(({ code }) => code);
  for (const code of codes) if (code !== null) errorCodeSchema.parse(code);
});
