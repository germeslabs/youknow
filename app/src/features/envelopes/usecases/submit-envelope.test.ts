import { type Deployment, hashForecast } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import { createNodeCheck } from "#/platform/chain/node-check";
import { createSqliteEnvelopeStore } from "../adapters/sqlite-envelope-store";
import { MAX_ENVELOPES_PER_ROUND } from "../domain/envelope";
import {
	createPendingEnvelopes,
	MAX_UNUSED,
} from "../domain/pending-envelopes";
import { type SubmitEnvelopeInput, submitEnvelope } from "./submit-envelope";

const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const bytes32 = (digit: string) => `0x${digit.repeat(64)}` as const;
const deployment: Deployment = {
	chainId: 84532,
	market: address("a"),
	abi: 1,
	deployBlock: 1,
	usdc: address("b"),
	priceSource: address("c"),
};
const input = {
	chainId: deployment.chainId,
	market: deployment.market,
	roundId: 1n,
	seller: address("1"),
	probs: [6200, 4500],
	salt: bytes32("2"),
} satisfies SubmitEnvelopeInput;

function setup(options: { now?: bigint; committed?: `0x${string}` } = {}) {
	const db = openDatabase();
	let salts = 0;
	const deps = {
		findMarket: (chainId: number, market: string) =>
			chainId === deployment.chainId &&
			market.toLowerCase() === deployment.market
				? deployment
				: undefined,
		reader: {
			loadRound: async (_: Deployment, roundId: bigint) =>
				roundId === 1n
					? {
							start: 100n,
							now: options.now ?? 50n,
							assets: [bytes32("a"), bytes32("b")],
						}
					: undefined,
			loadCommitHash: async (
				_: Deployment,
				_roundId: bigint,
				_seller: `0x${string}`,
			) => options.committed,
		},
		checkNodeKnows: createNodeCheck(db),
		store: createSqliteEnvelopeStore(db),
		pending: createPendingEnvelopes(),
		generateSalt: () => bytes32(String(++salts)),
		clock: { now: () => new Date(0) },
	};
	return {
		deps,
		submit: (change: Partial<SubmitEnvelopeInput> = {}, network = "direct") =>
			submitEnvelope(deps, { ...input, ...change }, network),
		/** What the worker has read from the contract. */
		seen: (name: string, roundId: string, account: string | null = null) =>
			db
				.prepare(
					"INSERT INTO events VALUES (84532, ?, 1, 0, ?, 0, ?, ?, NULL, ?, '{}')",
				)
				.run(deployment.market, name, name, roundId, account),
		rows: () => db.prepare("SELECT * FROM envelopes").all(),
		fill: () => {
			const insert = db.prepare(
				"INSERT INTO envelopes VALUES (84532, ?, ?, '1', '0x', '[]', '0x', 0)",
			);
			for (let index = 0; index < MAX_ENVELOPES_PER_ROUND; index++)
				insert.run(deployment.market, String(index));
		},
	};
}

it("stores the forecast under its hash", async () => {
	const { submit, rows } = setup();
	expect((await submit()).commitHash).toBe(hashForecast(input));
	expect(rows()).toMatchObject([
		{
			commit_hash: hashForecast(input),
			round_id: "1",
			seller: input.seller,
			probs: "[6200,4500]",
			salt: input.salt,
		},
	]);
});

it("accepts the same forecast again and keeps one row", async () => {
	const { submit, rows } = setup();
	expect(await submit()).toEqual(await submit());
	expect(rows()).toHaveLength(1);
});

it("answers a repeat without asking the node, also when it is silent", async () => {
	const { deps, submit } = setup();
	const first = await submit();
	deps.reader.loadRound = async () => {
		throw new Error("asked the node");
	};
	expect(await submit()).toEqual(first);
});

it("stores one row however the address of the market is typed", async () => {
	const { submit, rows } = setup();
	await submit();
	await submit({ market: `0x${"A".repeat(40)}` });
	expect(rows()).toHaveLength(1);
});

it("does not repeat a value of a wrong size in the error", async () => {
	const { submit } = setup();
	for (const change of [
		{ probs: [70_123, 4500] },
		{ salt: "0xfeedbeef" },
	] as const) {
		const error = await submit(change).catch((caught) => caught);
		expect(error).toMatchObject({ code: "envelopes.bad_forecast" });
		expect(`${error.stack} ${error.cause}`).not.toMatch(/70123|feedbeef/);
	}
});

it("makes a new salt every time when there is none, so a repeat tells nothing about the first", async () => {
	const { submit, rows } = setup();
	const first = await submit({ salt: undefined });
	const second = await submit({ salt: undefined });
	expect(second.commitHash).not.toBe(first.commitHash);
	expect(rows()).toHaveLength(2);
});

it.each([
	["an unknown market", { market: address("d") }, "envelopes.unknown_market"],
	["another chain", { chainId: 1 }, "envelopes.unknown_market"],
	["an unknown round", { roundId: 2n }, "envelopes.unknown_round"],
	["too few probabilities", { probs: [6200] }, "envelopes.wrong_length"],
	["too many", { probs: [1, 2, 3] }, "envelopes.wrong_length"],
])("refuses %s", async (_, change, code) => {
	const { submit, rows } = setup();
	await expect(submit(change)).rejects.toMatchObject({ code });
	expect(rows()).toHaveLength(0);
});

it("asks to repeat when the node is behind and does not know a round that the worker has seen", async () => {
	const { submit, seen, rows } = setup();
	seen("RoundOpened", "2");
	await expect(submit({ roundId: 2n })).rejects.toMatchObject({
		kind: "unavailable",
		code: "chain.behind",
	});
	await expect(submit({ roundId: 3n })).rejects.toMatchObject({
		kind: "not_found",
		code: "envelopes.unknown_round",
	});
	expect(rows()).toHaveLength(0);
});

it("asks to repeat when the node does not know the entry of a late forecast yet", async () => {
	const { submit, seen, rows } = setup({ now: 100n });
	seen("ForecastCommitted", "1", input.seller);
	await expect(submit()).rejects.toMatchObject({ code: "chain.behind" });
	expect(rows()).toHaveLength(0);
});

it("from the first second of the round accepts only the forecast of an existing entry", async () => {
	await expect(setup({ now: 100n }).submit()).rejects.toMatchObject({
		code: "envelopes.round_started",
	});
	await expect(
		setup({ now: 100n, committed: bytes32("9") }).submit(),
	).rejects.toMatchObject({ code: "envelopes.round_started" });

	const late = setup({ now: 100n, committed: hashForecast(input) });
	await late.submit();
	expect(late.rows()).toHaveLength(1);
});

it("in a full round accepts only the forecast of an existing entry", async () => {
	const strangers = setup();
	strangers.fill();
	await expect(strangers.submit()).rejects.toMatchObject({
		code: "envelopes.round_full",
	});

	const seller = setup({ committed: hashForecast(input) });
	seller.fill();
	await seller.submit();
	expect(seller.rows()).toHaveLength(MAX_ENVELOPES_PER_ROUND + 1);
});

const distinct = (index: number) => ({ probs: [6200, 4500 + index] });
const atLimit = { kind: "too_many", code: "envelopes.too_many_unused" };

it("counts concurrent inserts once and keeps repeats free at the network limit", async () => {
	const { submit, rows } = setup();
	await Promise.all(Array.from({ length: 25 }, () => submit()));
	const results = await Promise.allSettled(
		Array.from({ length: MAX_UNUSED + 1 }, (_, i) => submit(distinct(i + 1))),
	);
	expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(
		MAX_UNUSED - 1,
	);
	for (const result of results)
		if (result.status === "rejected")
			expect(result.reason).toMatchObject(atLimit);
	expect((await submit()).commitHash).toBe(hashForecast(input));
	await expect(submit({ seller: address("2") })).rejects.toMatchObject(atLimit);
	expect(rows()).toHaveLength(MAX_UNUSED);
});

it("isolates networks, chains, markets and rounds, including a repeat from another network", async () => {
	const { deps, submit, rows } = setup();
	deps.findMarket = (chainId, market) => ({
		...deployment,
		chainId,
		market: market.toLowerCase() as `0x${string}`,
	});
	const loadRound = deps.reader.loadRound;
	deps.reader.loadRound = (market) => loadRound(market, 1n);
	for (let i = 0; i < MAX_UNUSED; i++) await submit(distinct(i));
	await expect(
		submit({ ...distinct(MAX_UNUSED), market: address("A") }),
	).rejects.toMatchObject(atLimit);
	await submit({}, "another");
	for (let i = MAX_UNUSED; i < 2 * MAX_UNUSED; i++)
		await submit(distinct(i), "another");
	await submit({ chainId: 1 });
	await submit({ market: address("b") });
	await submit({ roundId: 2n });
	expect(rows()).toHaveLength(2 * MAX_UNUSED + 3);
});

it("releases only the matching seller's hash and only one concurrent request takes its place", async () => {
	const options = { now: 50n };
	const { deps, submit, rows } = setup(options);
	for (let i = 0; i < MAX_UNUSED - 1; i++) await submit(distinct(i));
	const other = address("2");
	await submit({ seller: other });
	const commits = new Map([[other, hashForecast(input)]]);
	let checks = 0;
	deps.reader.loadCommitHash = async (_, __, seller) => {
		if (seller === other) checks++;
		return commits.get(seller);
	};
	await expect(submit(distinct(MAX_UNUSED))).rejects.toMatchObject(atLimit);
	commits.set(input.seller, hashForecast(input));
	options.now++;
	const results = await Promise.allSettled([
		submit({ seller: address("3") }),
		submit({ seller: address("4") }),
	]);
	expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
	await expect(submit(distinct(MAX_UNUSED + 1))).rejects.toMatchObject(atLimit);
	expect(checks).toBe(2);
	expect(rows()).toHaveLength(MAX_UNUSED + 1);
});

it("admits an existing entry above the network limit without freeing an unrelated place", async () => {
	const { submit, rows } = setup({ committed: hashForecast(input) });
	for (let i = 1; i <= MAX_UNUSED; i++) await submit(distinct(i));
	await submit();
	await expect(submit(distinct(MAX_UNUSED + 1))).rejects.toMatchObject(atLimit);
	expect(rows()).toHaveLength(MAX_UNUSED + 1);
});

it("retries a failed check of a pending entry without losing quota information", async () => {
	const { deps, submit, seen, rows } = setup();
	for (let i = 0; i < MAX_UNUSED; i++) await submit(distinct(i));
	seen("ForecastCommitted", "1", input.seller);
	const next = { seller: address("3") };
	await expect(submit(next)).rejects.toMatchObject({ code: "chain.behind" });
	expect(rows()).toHaveLength(MAX_UNUSED);
	deps.reader.loadCommitHash = async (_, __, seller) =>
		seller === input.seller ? hashForecast(input) : undefined;
	await submit(next);
	expect(rows()).toHaveLength(MAX_UNUSED + 1);
});

it("forgets counts at the round start on that chain without deleting envelopes", async () => {
	const { deps, submit, rows } = setup();
	for (let i = 0; i < MAX_UNUSED; i++) await submit(distinct(i));
	const envelope = await submit();
	const round = { now: 50n, start: 100n, assets: [] };
	const quota = deps.pending(envelope, round, "direct");
	deps.pending({ ...envelope, chainId: 1 }, { ...round, now: 100n }, "direct");
	expect(quota.full()).toBe(true);
	deps.pending(envelope, { ...round, now: 100n }, "direct");
	expect(quota.full()).toBe(false);
	expect(rows()).toHaveLength(MAX_UNUSED);
});
