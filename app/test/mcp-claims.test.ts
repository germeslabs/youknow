import { youKnowMarketAbis } from "@youknow/shared";
import { decodeFunctionData } from "viem";
import { beforeEach, expect, it, vi } from "vitest";
import { agent, deployment, entry, startMarket } from "./support/mcp-market";

const address = agent.address;
const account = address.toLowerCase();

beforeEach(() => {
	vi.spyOn(console, "info").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
});

/** The agent sold entry 5 and bought entry 6. */
async function startWithClaims() {
	const market = await startMarket();
	market.addEvent("ForecastCommitted", "5", {}, account);
	market.addEvent("ForecastBought", "6", {}, account);
	market.catchUp(market.chain.now);
	return market;
}

it("shows money that waits, then is ready, then is paid", async () => {
	const { call, chain, addEvent } = await startWithClaims();

	const waiting = await call("prepare_claim", { address });
	expect(waiting).toMatchObject({
		claims: [
			{ kind: "refund", state: "waiting", amount: null },
			{ kind: "payout", state: "waiting", amount: null },
		],
	});
	expect(waiting.summary).toContain("2 waiting");
	expect(waiting.claims[0].transaction).toBeUndefined();

	chain.claimable = [true, 2_504_000n];
	addEvent("PayoutClaimed", "5", { amount: "5600000" }, account);
	const ready = await call("prepare_claim", { address });
	expect(ready.summary).toContain("5.6 USDC paid, 2.504 USDC ready, 0 waiting");
	expect(ready.claims).toMatchObject([
		{ kind: "refund", state: "ready", amount: "2504000", txHash: null },
		{ kind: "payout", entry, state: "paid", amount: "5600000", txHash: "0x3" },
	]);
	expect(ready.claims[1].transaction).toBeUndefined();
});

it("does not say that a result is unknown right after the money was paid", async () => {
	const { call, chain, addEvent } = await startMarket();
	addEvent("ForecastBought", "5", {}, account);
	chain.claimable = [true, 1_000_000n];
	const stateNow = async () => {
		const { claims, summary } = await call("prepare_claim", { address });
		return { state: claims[0].state, summary };
	};
	expect((await stateNow()).state).toBe("ready");

	// The contract has paid, and the worker has not read the event yet.
	chain.claimable = [false, 0n];
	const between = await stateNow();
	expect(between.state).toBe("waiting");
	expect(between.summary).toContain("a payment just made");

	addEvent("RefundClaimed", "5", { amount: "1000000" }, account);
	expect((await stateNow()).state).toBe("paid");
});

it.each([
	["ForecastBought", "claimRefund"],
	["ForecastCommitted", "claimPayout"],
])("gives the transaction for %s", async (event, functionName) => {
	const { call, chain, addEvent, catchUp } = await startMarket();
	addEvent(event, "5", {}, account);
	catchUp(chain.now);
	chain.claimable = [true, 1n];

	const { claims } = await call("prepare_claim", { address });
	const { data, ...rest } = claims[0].transaction;
	expect(rest).toEqual({ chainId: 84532, to: deployment.market, value: "0" });
	expect(decodeFunctionData({ abi: youKnowMarketAbis[1], data })).toEqual({
		functionName,
		args: [5n],
	});
});

it("does not say that there is nothing when nothing was read", async () => {
	const { call } = await startMarket();
	const { claims, warning } = await call("prepare_claim", { address });

	expect(claims).toEqual([]);
	expect(warning).toContain("incomplete");
});
