import { randomInt } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { deployments } from "@youknow/shared";
import { createMcpClient } from "./mcp-client";
import { createRecords } from "./records";
import { createTraders } from "./traders";
import { readWallet } from "./wallet";

const BASE_SEPOLIA = 84532;
const PAUSE_MS = 10_000;
/** 1 USDC. */
const PRICE = 1_000_000n;

const { values } = parseArgs({
	options: {
		copies: { type: "string", default: "1" },
		url: { type: "string", default: "https://app.youknow.markets/api/mcp" },
	},
});
const copies = Number(values.copies);
if (!Number.isInteger(copies) || copies < 1 || copies > 20) throw new Error("--copies is a whole number from 1 to 20");
const deployment = deployments.current;
if (deployment?.chainId !== BASE_SEPOLIA) throw new Error("The current market is not on Base Sepolia");

const seller = readWallet("SELLER_PRIVATE_KEY");
const buyer = readWallet("BUYER_PRIVATE_KEY");
if (seller.address === buyer.address) throw new Error("The seller and the buyer must be two wallets");

const log = (text: string) => process.stdout.write(`${new Date().toISOString()} ${text}\n`);
const folder = join(homedir(), ".config", "youknow-testnet", "rounds");
const step = createTraders({
	callTool: createMcpClient(values.url),
	deployment,
	seller,
	buyer,
	records: createRecords(folder, log),
	price: PRICE,
	copies,
	chooseProbability,
	clock: () => Math.floor(Date.now() / 1_000),
	log,
});

log(`Seller ${seller.address}, buyer ${buyer.address}, market ${deployment.market}. Records are in ${folder}`);
for (;;) {
	try {
		await step();
	} catch (error) {
		log(error instanceof Error ? error.message : String(error));
	}
	await sleep(PAUSE_MS);
}

/** Test traffic, not an opinion: a random side with 56% to 80%, so that rounds end with hits and with misses. */
function chooseProbability(): number {
	const strength = randomInt(56, 81) * 100;
	return randomInt(2) === 0 ? strength : 10_000 - strength;
}
