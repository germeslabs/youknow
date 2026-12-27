import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { assetScore, deployments, hashForecast, SCORE_SCALE, UNREVEALED_SCORE, youKnowMarketAbis } from "@youknow/shared";
import { createPublicClient, createWalletClient, erc20Abi, formatUnits, type Hex, http } from "viem";
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { collateralOf } from "./checks";
import { type CallTool, createMcpClient } from "./mcp-client";
import { createRecords } from "./records";
import { createTraders } from "./traders";

/**
 * Plays one special case in each of five short rounds and compares every payment with the rules of the market:
 * `pnpm scenarios --after 1` takes the five rounds after round 1, in the order of their numbers. Test money only.
 */
const [, , flag, value] = process.argv;
const after = Number(value);
if (flag !== "--after" || !Number.isInteger(after) || after < 0) throw new Error("Use --after <number of the last old round>");
const current = deployments.current;
if (current?.chainId !== baseSepolia.id) throw new Error("The current market is not on Base Sepolia");
const deployment = current;

type Party = { name: string; account: PrivateKeyAccount };
type RoundView = {
	phase: string;
	start: number;
	assets: { asset: string; endedHigher: boolean | null }[];
	entries: { entry: string; seller: string; scorePercent: number | null; state: string; isForSale: boolean }[];
};
type Sale = {
	seller: Party;
	/** Undefined: nobody buys. */
	buyer?: Party;
	price: bigint;
	copies: number;
	/** Basis points for every asset. Undefined: the forecast is never revealed. */
	probability?: number;
};

const seller = readParty("seller", "SELLER_PRIVATE_KEY");
const buyer = readParty("buyer", "BUYER_PRIVATE_KEY");
const ONE = 1_000_000n;
const callTool = createMcpClient("https://app.youknow.markets/api/mcp");
const chain = createPublicClient({ chain: baseSepolia, transport: http() });
const log = (text: string) => process.stdout.write(`${new Date().toISOString().slice(11, 19)} ${text}\n`);
const results: string[] = [];
const report = (isRight: boolean, text: string) => {
	results.push(`${isRight ? "PASS" : "FAIL"} ${text}`);
	log(results.at(-1) ?? "");
};

const cases: { title: string; play: (round: string, title: string) => Promise<void> }[] = [
	{
		title: "opposite forecasts of 80%",
		play: async (round, title) => {
			await Promise.all([
				trade(round, title, { seller, buyer, price: ONE, copies: 1, probability: 8_000 }),
				trade(round, title, { seller: buyer, buyer: seller, price: ONE, copies: 1, probability: 2_000 }),
				refusals(round),
			]);
		},
	},
	{ title: "exactly 50%", play: (round, title) => trade(round, title, { seller, buyer, price: ONE, copies: 1, probability: 5_000 }) },
	{ title: "nobody buys", play: (round, title) => trade(round, title, { seller, price: ONE, copies: 1, probability: 7_000 }) },
	{
		title: "one of two copies sold at 1.5 USDC",
		play: (round, title) => trade(round, title, { seller, buyer, price: 1_500_000n, copies: 2, probability: 6_500 }),
	},
	{ title: "never revealed", play: neverRevealed },
];

log(`Waiting for ${cases.length} rounds after round ${after}. Stop the ordinary trading script first`);
const started = new Set<number>();
const games: Promise<void>[] = [];
while (started.size < cases.length) {
	const { rounds } = (await retry(() => callTool("list_rounds", {}))) as { rounds: { round: string }[] };
	for (const { round } of rounds) {
		const index = Number(round.split("/")[2]) - after - 1;
		const chosen = cases[index];
		if (!chosen || started.has(index)) continue;
		started.add(index);
		log(`round ${index + after + 1}: ${chosen.title}`);
		games.push(
			chosen.play(round, chosen.title).catch((error) => report(false, `${chosen.title}: ${error instanceof Error ? error.message.split("\n")[0] : error}`)),
		);
	}
	await sleep(4_000);
}
await Promise.all(games);
log(`\n${results.join("\n")}`);

/** The ordinary traders, limited to one round. */
async function trade(round: string, title: string, sale: Sale) {
	const { price, copies, probability } = sale;
	const paid: Record<string, string> = {};
	const only: CallTool = async (tool, input) => {
		if (tool === "prepare_buy" && !sale.buyer) throw new Error("nobody buys here");
		const answer = await callTool(tool, input);
		if (tool === "list_rounds") return { ...answer, rounds: (answer.rounds as { round: string }[]).filter((one) => one.round === round) };
		return answer;
	};
	const folder = join(homedir(), ".config", "youknow-testnet", "scenarios", sale.seller.name);
	const records = createRecords(folder, log);
	const step = createTraders({
		callTool: only,
		deployment,
		seller: sale.seller.account,
		buyer: (sale.buyer ?? other(sale.seller)).account,
		records: { ...records, all: () => records.all().filter((record) => record.round === round) },
		price,
		copies,
		chooseProbability: () => probability ?? 0,
		clock: () => Math.floor(Date.now() / 1_000),
		log: (text) => {
			if (!text.includes("nobody buys here")) log(`${sale.seller.name} sells: ${text}`);
		},
	});
	for (;;) {
		await step().catch((error) => log(String(error)));
		const record = records.all().find((one) => one.round === round);
		// A record appears with the first signature, and after the start nothing is signed anymore.
		if (!record && (await hasStarted(round))) throw new Error("nothing was sold in time");
		if (record?.isFinished) {
			if (record.failure && !record.payout) throw new Error(record.failure);
			paid.payout = record.payout?.amount ?? "nothing";
			if (record.refund) paid.refund = record.refund.amount;
			return check(round, title, String(record.entry), sale, paid);
		}
		await sleep(5_000);
	}
}

async function hasStarted(round: string) {
	const { rounds } = (await retry(() => callTool("list_rounds", {}))) as { rounds: { round: string; phase: string }[] };
	return rounds.find((one) => one.round === round)?.phase !== "open";
}

/** The server never gets this forecast: both wallets call the contract themselves, so nobody can reveal it. */
async function neverRevealed(round: string, title: string) {
	const roundId = BigInt(round.split("/")[2] ?? 0);
	const collateral = collateralOf(ONE, 1);
	const { assets } = await look(round);
	const secret = { roundId, seller: seller.account.address, probs: assets.map(() => 7_000), salt: `0x${randomBytes(32).toString("hex")}` as Hex };
	await send(seller, "usdc", "approve", [deployment.market, collateral]);
	await send(seller, "market", "commitForecast", [roundId, hashForecast(secret), ONE, collateral]);
	const entryId = (await chain.readContract({
		address: deployment.market,
		abi: youKnowMarketAbis[1],
		functionName: "entryIdOf",
		args: [roundId, seller.account.address],
	})) as bigint;
	await send(buyer, "usdc", "approve", [deployment.market, ONE]);
	await send(buyer, "market", "buyForecast", [entryId]);
	const entry = `${round.split("/").slice(0, 2).join("/")}/${entryId}`;
	log(`${title}: entry ${entryId} is sold without the server`);
	await sleep(20_000);
	const seen = (await look(round)).entries.find((one) => one.entry === entry);
	report(seen?.isForSale === false, `${title}: the site does not sell an entry whose forecast it does not have`);
	for (;;) {
		const refund = await retry(() => claimOf(buyer, "refund", entry));
		if (refund) return check(round, title, entry, { seller, buyer, price: ONE, copies: 1 }, { refund });
		await sleep(15_000);
	}
}

/** What the server must refuse. None of these calls can move money. */
async function refusals(round: string) {
	const { assets } = await look(round);
	const all = (probability: number) => Object.fromEntries(assets.map(({ asset }) => [asset, probability]));
	// A new address: well-known ones have test USDC.
	const stranger = `0x${randomBytes(20).toString("hex")}`;
	const sell = (probabilities: object) => callTool("prepare_commit", { round, seller: stranger, probabilities });
	await refused("62 instead of 6200", /Basis points from 2000 to 8000/, () => sell(all(62)));
	await refused("a forecast without one of the assets", /envelopes\.wrong_assets/, () => sell({ ETH: 7_000 }));
	await refused("a sale without money", /payments\.too_little_usdc/, () => sell(all(7_000)));
	let entry: string | undefined;
	while (!entry) {
		await sleep(3_000);
		entry = (await look(round)).entries.find((one) => one.seller.toLowerCase() === seller.account.address.toLowerCase())?.entry;
	}
	await refused("a purchase without money", /payments\.too_little_usdc/, () => callTool("prepare_buy", { entry, buyer: stranger }));
	await refused("the forecast for a stranger", /envelopes\.not_bought/, () => callTool("get_forecast", { entry, buyer: stranger }));
}

/** The reason must be the expected one: a node that does not answer refuses everything. */
async function refused(what: string, reason: RegExp, run: () => Promise<unknown>) {
	for (let left = 8; ; left -= 1) {
		const answer = await run().then(
			() => "it was accepted",
			(error) => String(error),
		);
		if (!reason.test(answer) && left > 0 && /unavailable|50\d|fetch failed|timeout/i.test(answer)) {
			await sleep(5_000);
			continue;
		}
		return report(reason.test(answer), `refusal: ${what} (${answer.slice(0, 110)})`);
	}
}

/** Computes the payments from the probabilities and the result of the round, and compares them with the real ones. */
async function check(round: string, title: string, entry: string, sale: Sale, paid: Record<string, string>) {
	let view = await look(round);
	const find = () => view.entries.find((one) => one.entry === entry);
	// The site learns the score from an event, up to some seconds after the money.
	for (let left = 10; left > 0 && find()?.scorePercent == null; left -= 1) {
		await sleep(3_000);
		view = await look(round);
	}
	const { assets } = view;
	const { price, copies, probability } = sale;
	const sum = assets.reduce((total, { endedHigher }) => total + assetScore(probability ?? 0, endedHigher === true), 0n);
	const score = probability === undefined ? UNREVEALED_SCORE : sum / BigInt(assets.length);
	// The contract rounds the seller's share down, also below zero.
	const product = price * score;
	const share = product / SCORE_SCALE - (product < 0n && product % SCORE_SCALE !== 0n ? 1n : 0n);
	const sold = sale.buyer ? 1n : 0n;
	const expected: Record<string, bigint> = { payout: collateralOf(price, copies) + sold * share, refund: price - share };
	const outcome = assets.map(({ asset, endedHigher }) => `${asset} ${endedHigher ? "up" : "down"}`).join(", ");
	const shown = find()?.scorePercent;
	const isSameScore = shown != null && Math.abs(shown - Number(score) / 1e8) < 1e-6;
	report(isSameScore, `${title}, ${sale.seller.name} sells: score ${shown}% of expected ${Number(score) / 1e8}% (${outcome})`);
	for (const [kind, amount] of Object.entries(paid)) {
		const right = expected[kind] ?? 0n;
		report(amount === String(right), `${title}, ${sale.seller.name} sells: ${kind} ${amount} of expected ${right} (${formatUnits(right, 6)} USDC)`);
	}
}

async function claimOf(party: Party, kind: string, entry: string) {
	const { claims } = (await callTool("prepare_claim", { address: party.account.address })) as {
		claims: { kind: string; entry: string; state: string; amount: string | null }[];
	};
	const claim = claims.find((one) => one.kind === kind && one.entry === entry);
	return claim?.state === "paid" ? (claim.amount ?? undefined) : undefined;
}

function look(round: string) {
	return retry(() => callTool("get_round", { round })) as Promise<RoundView>;
}

async function send(party: Party, target: "market" | "usdc", functionName: string, args: readonly unknown[]) {
	const wallet = createWalletClient({ account: party.account, chain: baseSepolia, transport: http() });
	const address = target === "market" ? deployment.market : deployment.usdc;
	const abi = target === "market" ? youKnowMarketAbis[1] : erc20Abi;
	const { request } = await chain.simulateContract({ account: party.account, address, abi, functionName, args } as never);
	const hash = await wallet.writeContract(request as never);
	const { status } = await chain.waitForTransactionReceipt({ hash, confirmations: 2 });
	if (status !== "success") throw new Error(`${functionName} reverted`);
	log(`${party.name}: ${functionName} ${hash}`);
}

async function retry<T>(run: () => Promise<T>): Promise<T> {
	for (let left = 5; ; left -= 1) {
		try {
			return await run();
		} catch (error) {
			if (left === 0) throw error;
			await sleep(3_000);
		}
	}
}

function other(party: Party) {
	return party === seller ? buyer : seller;
}

function readParty(name: string, variable: string): Party {
	const key = process.env[variable];
	if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error(`${variable} is not set or is not a private key`);
	return { name, account: privateKeyToAccount(key as Hex) };
}
