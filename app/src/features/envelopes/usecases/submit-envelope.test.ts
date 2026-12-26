import { type Deployment, hashForecast } from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import { expect, it } from "vitest";
import { createSqliteEnvelopeStore } from "../adapters/sqlite-envelope-store";
import { MAX_ENVELOPES_PER_ROUND } from "../domain/envelope";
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
			chainId === deployment.chainId && market === deployment.market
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
			loadCommitHash: async () => options.committed,
		},
		store: createSqliteEnvelopeStore(db),
		generateSalt: () => bytes32(String(++salts)),
		clock: { now: () => new Date(0) },
	};
	return {
		submit: (change: Partial<SubmitEnvelopeInput> = {}) =>
			submitEnvelope(deps, { ...input, ...change }),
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
