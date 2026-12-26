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

type Market = Awaited<ReturnType<typeof startMarket>>;

/** The agent sells or buys an entry: the event is stored and the contract says the same. */
function trade({ chain, addEvent }: Market, event: string, entryId: string) {
	addEvent(event, entryId, {}, account);
	if (event === "ForecastBought") chain.buyers.add(account);
	else chain.entryOf.set(account, BigInt(entryId));
}

/** The agent sold entry 5 and bought entry 6. */
async function startWithClaims() {
	const market = await startMarket();
	trade(market, "ForecastCommitted", "5");
	trade(market, "ForecastBought", "6");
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

it.each([
	["ForecastBought", "RefundClaimed"],
	["ForecastCommitted", "PayoutClaimed"],
])("shows a payment before its event is read: %s", async (made, paid) => {
	const market = await startMarket();
	const { call, chain, addEvent } = market;
	trade(market, made, "5");
	chain.claimable = [true, 1_000_000n];
	const stateNow = async () => {
		const { claims, summary } = await call("prepare_claim", { address });
		return { ...claims[0], summary };
	};
	expect((await stateNow()).state).toBe("ready");

	// The contract has paid, and the worker has not read the event yet.
	chain.claimable = [false, 0n];
	chain.isPaid = true;
	const between = await stateNow();
	expect(between).toMatchObject({ state: "paid", amount: null, txHash: null });
	expect(between.transaction).toBeUndefined();
	expect(between.summary).toContain("1 more just paid");

	addEvent(paid, "5", { amount: "1000000" }, account);
	const after = await stateNow();
	expect(after).toMatchObject({ state: "paid", amount: "1000000" });
	expect(after.summary).not.toContain("just paid");
});

it.each([
	["ForecastBought", "claimRefundFor", [5n, address]],
	["ForecastCommitted", "claimPayoutFor", [5n]],
])("gives the transaction for %s", async (event, functionName, args) => {
	const market = await startMarket();
	const { call, chain, catchUp } = market;
	trade(market, event, "5");
	catchUp(chain.now);
	chain.claimable = [true, 1n];

	const { claims } = await call("prepare_claim", { address });
	const { data, ...rest } = claims[0].transaction;
	expect(rest).toEqual({ chainId: 84532, to: deployment.market, value: "0" });
	expect(decodeFunctionData({ abi: youKnowMarketAbis[1], data })).toEqual({
		functionName,
		args,
	});
});

it("does not say that there is nothing when nothing was read", async () => {
	const { call } = await startMarket();
	const { claims, warning } = await call("prepare_claim", { address });

	expect(claims).toEqual([]);
	expect(warning).toContain("incomplete");
});

it("offers no transaction for a payout of zero", async () => {
	const market = await startMarket();
	trade(market, "ForecastCommitted", "5");
	market.chain.claimable = [true, 0n];

	const { claims } = await market.call("prepare_claim", { address });
	expect(claims[0]).toMatchObject({ state: "ready", amount: "0" });
	expect(claims[0].transaction).toBeUndefined();
});

it("promises no time for an amount while the data is old", async () => {
	const market = await startMarket();
	const { call, chain, catchUp } = market;
	trade(market, "ForecastBought", "5");
	chain.isPaid = true;
	catchUp(chain.now);
	const fresh = await call("prepare_claim", { address });
	expect(fresh.summary).toContain("follows in a few seconds");

	catchUp(chain.now - 1000n);
	const old = await call("prepare_claim", { address });
	expect(old.warning).toContain("old");
	expect(old.summary).toContain(old.warning);
	expect(old.summary).not.toContain("few seconds");
});

it("gives every claim once over several pages", async () => {
	const market = await startMarket();
	for (let id = 1; id <= 51; id++) trade(market, "ForecastBought", String(id));

	const first = await market.call("prepare_claim", { address });
	const second = await market.call("prepare_claim", {
		address,
		cursor: first.nextCursor,
	});
	expect(second.nextCursor).toBeNull();
	const entries = [...first.claims, ...second.claims].map(
		(claim: { entry: string }) => claim.entry,
	);
	expect(first.claims).toHaveLength(50);
	expect(new Set(entries).size).toBe(51);
});
