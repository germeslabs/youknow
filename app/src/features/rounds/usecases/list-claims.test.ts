import type { Deployment } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { expect, it, vi } from "vitest";
import type { ChainClient } from "#/platform/chain/client";
import { createSqliteClaimStore } from "../adapters/sqlite-claim-store";
import { createSqliteRoundStore } from "../adapters/sqlite-round-store";
import { createClaimableReader } from "../adapters/viem-claimable";
import { listClaims } from "./list-claims";

const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const deployment: Deployment = {
	chainId: 84532,
	market: address("a"),
	abi: 1,
	deployBlock: 1,
	usdc: address("b"),
	priceSource: address("c"),
};
const alice = address("1");
const bob = address("2");

function setup() {
	const db = openDatabase();
	const insert = db.prepare(
		"INSERT INTO events VALUES (84532, ?, ?, 0, ?, 0, ?, '1', ?, ?, ?)",
	);
	let block = 0;
	/** What the contract says. Entry 9 has no result yet. */
	const chain = {
		isPaid: false,
		knowsPurchase: true,
		entry: { seller: alice as string, roundId: 1n },
	};
	const multicall = vi.fn(async ({ contracts }) =>
		contracts.map(
			({ functionName, args }: { functionName: string; args: bigint[] }) => {
				if (functionName === "purchaseOf")
					return chain.knowsPurchase ? (chain.isPaid ? 2 : 1) : 0;
				if (functionName === "getEntry")
					return { ...chain.entry, payoutClaimed: chain.isPaid };
				return args[0] === 9n || chain.isPaid
					? [false, 0n]
					: [true, 25_040_000n];
			},
		),
	);
	const deps = {
		markets: [deployment],
		store: createSqliteRoundStore(db),
		claims: createSqliteClaimStore(db),
		loadClaimable: createClaimableReader(
			{ multicall } as unknown as Pick<ChainClient, "multicall">,
			(_, market) => (market === deployment.market ? deployment : undefined),
		),
	};
	return {
		deps,
		chain,
		multicall,
		add: (
			name: string,
			entryId: number,
			account: string,
			data: object = {},
			market: string = deployment.market,
		) =>
			insert.run(
				market,
				++block,
				`0x${block}`,
				name,
				String(entryId),
				account,
				JSON.stringify(data),
			),
	};
}

it("lists what was paid, what can be claimed and what has to wait", async () => {
	const { deps, add, multicall } = setup();
	add("ForecastCommitted", 1, alice);
	add("ForecastBought", 2, alice);
	add("ForecastBought", 2, bob);
	add("ForecastBought", 9, alice);
	// Alice also bought a copy of her own entry.
	add("ForecastBought", 1, alice);
	add("ForecastCommitted", 3, alice, {}, address("d"));
	add("RefundClaimed", 1, alice, { amount: "7" });
	add("RefundClaimed", 2, bob, { amount: "8" });

	const { items, nextCursor } = await listClaims(deps, alice);
	const common = { chainId: 84532, market: deployment.market, roundId: "1" };
	const unpaid = { claimed: false, txHash: null };
	expect(items).toEqual([
		{
			...common,
			kind: "refund",
			entryId: "1",
			ready: false,
			amount: "7",
			claimed: true,
			txHash: "0x7",
		},
		{
			...common,
			...unpaid,
			kind: "refund",
			entryId: "9",
			ready: false,
			amount: null,
		},
		{
			...common,
			...unpaid,
			kind: "refund",
			entryId: "2",
			ready: true,
			amount: "25040000",
		},
		{
			...common,
			...unpaid,
			kind: "payout",
			entryId: "1",
			ready: true,
			amount: "25040000",
		},
	]);
	expect(nextCursor).toBeNull();
	expect(multicall).toHaveBeenCalledOnce();
	expect(
		multicall.mock.calls[0]?.[0].contracts.map(
			({ functionName, args }: { functionName: string; args: unknown[] }) => [
				functionName,
				...args,
			],
		),
	).toEqual([
		["claimableRefund", 9n, alice],
		["claimableRefund", 2n, alice],
		["claimablePayout", 1n],
		["purchaseOf", 9n, alice],
		["purchaseOf", 2n, alice],
		["getEntry", 1n],
	]);
});

it("never shows paid money as waiting while the event of the payout is on its way", async () => {
	const { deps, add, chain } = setup();
	add("ForecastCommitted", 1, alice);
	add("ForecastBought", 2, alice);
	const states = async () =>
		(await listClaims(deps, alice)).items.map(
			({ ready, claimed, amount, txHash }) => [ready, claimed, amount, txHash],
		);
	expect(await states()).toEqual([
		[true, false, "25040000", null],
		[true, false, "25040000", null],
	]);
	chain.isPaid = true;
	expect(await states()).toEqual([
		[false, true, null, null],
		[false, true, null, null],
	]);
	add("PayoutClaimed", 1, alice, { amount: "7" });
	add("RefundClaimed", 2, alice, { amount: "8" });
	expect(await states()).toEqual([
		[false, true, "8", "0x4"],
		[false, true, "7", "0x3"],
	]);
});

it("asks to repeat when the node contradicts the stored events", async () => {
	const behind = { kind: "unavailable", code: "chain.behind" };
	const buyer = setup();
	buyer.add("ForecastBought", 2, alice);
	buyer.chain.knowsPurchase = false;
	await expect(listClaims(buyer.deps, alice)).rejects.toMatchObject(behind);

	const { deps, add, chain } = setup();
	add("ForecastCommitted", 1, alice);
	for (const entry of [
		{ seller: bob, roundId: 1n },
		{ seller: alice, roundId: 2n },
	]) {
		chain.entry = entry;
		await expect(listClaims(deps, alice)).rejects.toMatchObject(behind);
	}
});

it("goes on with the next page, and asks the node nothing without unpaid claims", async () => {
	const { deps, add, multicall } = setup();
	expect((await listClaims(deps, alice)).items).toEqual([]);
	expect(multicall).not.toHaveBeenCalled();
	for (let entry = 1; entry <= 51; entry++) add("ForecastBought", entry, alice);
	const first = await listClaims(deps, alice);
	expect(first.items).toHaveLength(50);
	const second = await listClaims(deps, alice, first.nextCursor ?? undefined);
	expect(second.items.map(({ entryId }) => entryId)).toEqual(["1"]);
	expect(second.nextCursor).toBeNull();
});
