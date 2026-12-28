import { randomInt } from "node:crypto";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { deployments } from "./shared/index";
import { drawFrom, readSignal, type Signal } from "./members";
import { type CallTool, createMcpClient, ToolError } from "./mcp-client";
import { createRecords } from "./records";
import { createTraders } from "./traders";
import { folder as home, ourBuyers, ourSellers } from "./wallet";
import { activeGroups } from "./check";

/** Many test wallets in the same rounds, so that the pages have something to show. See README.md. */
const PAUSE_MS = 10_000;
const deployment = deployments.current;
if (deployment?.chainId !== 84532) throw new Error("The current market is not on Base Sepolia");

const log = (text: string) => process.stdout.write(`${new Date().toISOString().slice(11, 19)} ${text}\n`);
const direct = createMcpClient(process.env.MCP_URL ?? "https://app.youknow.markets/api/mcp");
const folder = join(home, "rounds");
const signals = new Map<string, Signal>();
const sellerWallets = ourSellers().filter(s => activeGroups.some(g => g.sellers.includes(s.name)));
const buyerWallets = ourBuyers().filter(b => activeGroups.some(g => g.buyers.includes(b.name)));
if (sellerWallets.length === 0 || buyerWallets.length === 0) throw new Error("There are no wallets yet. Run: npm run wallets");
const COPIES = 2;
const wallets = [...sellerWallets, ...buyerWallets];
if (new Set(wallets.map(({ account }) => account.address)).size !== wallets.length) {
	throw new Error("Every member needs a wallet of its own");
}

/** All members read the same lists, so one answer serves them for a few seconds. An older one would have an old time. */
const KEEP_MS = 5_000;
const answers = new Map<string, { askedAt: number; answer: Promise<Record<string, unknown>> }>();
// One queue per kind of call, shared by all groups. Leave headroom below 300 writes and 600 reads per minute.
const next = { read: 0, write: 0 };
const paced: CallTool = async (tool, input) => {
	const kind = tool === "prepare_buy" || tool === "prepare_commit" ? "write" : "read";
	const now = performance.now();
	const slot = Math.max(now, next[kind]);
	next[kind] = slot + (kind === "write" ? 300 : 150);
	if (slot > now) await sleep(slot - now);
	return direct(tool, input);
};
const shared: CallTool = (tool, input) => {
	if (tool !== "list_rounds" && tool !== "get_round" && tool !== "prepare_claim") return paced(tool, input);
	const key = `${tool} ${JSON.stringify(input)}`;
	const known = answers.get(key);
	if (known && Date.now() - known.askedAt < KEEP_MS) return known.answer;
	const answer = paced(tool, input);
	answers.set(key, { askedAt: Date.now(), answer });
	return answer;
};

const common = { deployment, clock: () => Math.floor(Date.now() / 1_000), copies: COPIES };
/** Expected in every pass, so they are not worth a line. */
const quiet = /nobody buys here|payments\.sold_out|our entry is not in the list yet|is on another market|skipped, too little time/;
const logFor = (who: string) => (text: string) => {
	if (!quiet.test(text)) log(`${who}: ${text}`);
};

const sellingSteps = sellerWallets.map(({ name, price, account, choose }) =>
	createTraders({
		...common,
		callTool: async (tool, input) => {
			if (tool === "prepare_buy") throw new Error("nobody buys here");
			return shared(tool, input);
		},
		seller: account,
		buyer: account,
		price,
		records: createRecords(join(folder, name), log),
		chooseProbability: (asset) => {
			const signal = signals.get(asset);
			if (!signal) throw new Error(`there are no prices of ${asset}`);
			return Math.round(choose(signal, randomInt(1_000_000) / 1_000_000));
		},
		log: logFor(name),
	}),
);

/** A buyer and one seller: the traders find the entry of that seller and buy a copy, as after a change of the computer. */
const buyingSteps = buyerWallets.flatMap((buyer) =>
	sellerWallets.filter(seller => activeGroups.some(g => g.buyers.includes(buyer.name) && g.sellers.includes(seller.name))).map((seller) =>
		createTraders({
			...common,
			callTool: async (tool, input) => {
				if (tool === "prepare_commit") throw new ToolError("envelopes.already_committed", "Another member sells");
				const answer = await shared(tool, input);
				if (tool !== "list_rounds") return answer;
				const wanted = ({ round }: { round: string }) => drawFrom(`${round} ${buyer.name} ${seller.name}`) < seller.demand;
				return { ...answer, rounds: (answer.rounds as { round: string }[]).filter(wanted) };
			},
			seller: seller.account,
			buyer: buyer.account,
			price: seller.price,
			records: createRecords(join(folder, `${buyer.name}-${seller.name}`), log),
			chooseProbability: () => 0,
			log: (text) => {
				// The seller reports that itself.
				if (!text.includes("The seller got")) logFor(`${buyer.name} from ${seller.name}`)(text);
			},
		}),
	),
);

log(`${sellerWallets.length} sellers and ${buyerWallets.length} buyers. Records are in ${folder}`);
for (;;) {
	answers.clear();
	try {
		await loadSignals();
		await runAll(sellingSteps);
		answers.clear();
		await runAll(buyingSteps);
	} catch (error) {
		log(error instanceof Error ? error.message : String(error));
	}
	await sleep(PAUSE_MS);
}

/** A few at a time: the server sends the payments one after another anyway. */
async function runAll(steps: readonly (() => Promise<void>)[]) {
	const waiting = [...steps];
	const failures = new Set<string>();
	const run = async () => {
		for (let step = waiting.shift(); step; step = waiting.shift()) {
			await step().catch((error) => failures.add(error instanceof Error ? error.message : String(error)));
		}
	};
	await Promise.all(Array.from({ length: 4 }, run));
	for (const failure of failures) log(failure);
}

async function loadSignals() {
	for (const asset of ["ETH", "SOL", "BTC"]) {
		try {
			const url = `https://api.exchange.coinbase.com/products/${asset}-USD/candles?granularity=60`;
			const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
			const candles = (await response.json()) as number[][];
			const closes = candles.slice(0, 61).map((candle) => Number(candle[4]));
			if (closes.length > 10 && closes.every((close) => close > 0)) signals.set(asset, readSignal(closes));
		} catch {
			// The last known prices are good enough for a test forecast.
		}
	}
}
