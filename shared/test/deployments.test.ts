import { expect, it } from "vitest";
import { deployments, parseDeployments } from "../src/deployments";

const address = (digit: string) => `0x${digit.repeat(40)}`;
const item = { chainId: 84532, market: address("A"), abi: 1, deployBlock: 7, usdc: address("b"), priceSource: address("c") };

it("accepts the file in the repository", () => {
	expect(deployments.all).toBeInstanceOf(Array);
});

it("finds the current deployment whatever the case of the address, and stores lowercase", () => {
	const parsed = parseDeployments({ current: address("a"), deployments: [item] });
	expect(parsed.current?.market).toBe(address("a"));
	expect(parsed.all).toEqual([parsed.current]);
});

it.each([
	["no list", {}],
	["current that is not listed", { current: address("d"), deployments: [item] }],
	["no current although there are deployments", { current: null, deployments: [item] }],
	["the same market twice", { current: item.market, deployments: [item, { ...item, market: address("a") }] }],
	["a wrong address", { current: item.market, deployments: [{ ...item, usdc: "0x1" }] }],
	["an unknown ABI version", { current: item.market, deployments: [{ ...item, abi: 99 }] }],
	["a missing block", { current: item.market, deployments: [{ ...item, deployBlock: undefined }] }],
])("rejects %s", (_, value) => {
	expect(() => parseDeployments(value)).toThrow("deployments.json");
});
