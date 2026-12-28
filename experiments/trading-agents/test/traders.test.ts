import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { commitNonce, type Deployment, hashForecast } from "../src/shared/index";
import type { Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, expect, it } from "vitest";
import { type CallTool, ToolError } from "../src/mcp-client";
import { createRecords } from "../src/records";
import { createTraders } from "../src/traders";

const market = `0x${"a".repeat(40)}` as const;
const deployment: Deployment = {
	chainId: 84532,
	market,
	abi: 1,
	deployBlock: 1,
	usdc: `0x${"b".repeat(40)}`,
	priceSource: `0x${"c".repeat(40)}`,
};
const round = `84532/${market}/1`;
const entry = `84532/${market}/7`;
const salt = `0x${"1".repeat(64)}` as const;
const START = 2_000;

type Answer = Record<string, unknown>;
type Input = { seller: Hex; buyer: Hex; address: Hex; signature?: Hex };

let folder: string;
let sellerOf: () => Hex;
beforeEach(() => {
	folder = mkdtempSync(join(process.platform === "win32" ? homedir() : tmpdir(), "youknow-rounds-"));
});
afterEach(() => rmSync(folder, { recursive: true }));

/** A server that plays one round. A test replaces the answers that it is about. */
function setUp(replaced: Record<string, (input: Input) => Answer> = {}) {
	const seller = privateKeyToAccount(generatePrivateKey());
	sellerOf = () => seller.address;
	const buyer = privateKeyToAccount(generatePrivateKey());
	const calls: { name: string; input: Input }[] = [];
	const lines: string[] = [];
	const server = { now: 1_000, isPaid: false, clockError: 0 };
	const tools: Record<string, (input: Input) => Answer> = {
		list_rounds: () => ({
			now: server.now,
			rounds: [
				{ round, phase: server.now < START ? "open" : "live", start: START, assets: [{ asset: "ETH" }, { asset: "SOL" }] },
			],
		}),
		sign_sale: () => proposeSale(seller.address),
		send_sale: () => ({ state: "done", entry, txHash: "0xsale" }),
		sign_purchase: () => ({ state: "sign", orderId: "buy-1", typedData: { message: transfer(buyer.address, "1000000") } }),
		send_purchase: () => ({ state: "done", entry, txHash: "0xpurchase" }),
		get_forecast: () => ({ state: "wait" }),
		prepare_claim: ({ address }) => ({
			claims: [
				{
					kind: address === seller.address ? "payout" : "refund",
					entry,
					state: server.isPaid ? "paid" : "waiting",
					amount: server.isPaid ? "1300000" : null,
					txHash: server.isPaid ? "0xpaid" : null,
				},
			],
		}),
		...replaced,
	};
	const callTool: CallTool = async (tool, input) => {
		const step = "signature" in input ? "send" : "sign";
		const name = { prepare_commit: `${step}_sale`, prepare_buy: `${step}_purchase` }[tool] ?? tool;
		calls.push({ name, input: input as Input });
		const answer = tools[name];
		if (!answer) throw new Error(`no answer for ${name}`);
		return answer(input as Input);
	};
	/** Also a restart: only the files are kept. */
	const start = () =>
		createTraders({
			callTool,
			deployment,
			seller,
			buyer,
			records: createRecords(folder, (text) => lines.push(text)),
			price: 1_000_000n,
			copies: 1,
			chooseProbability: (asset) => (asset === "ETH" ? 7_000 : 3_000),
			clock: () => server.now + server.clockError,
			log: (text) => lines.push(text),
		});
	return { start, server, calls, lines, count: (name: string) => calls.filter((call) => call.name === name).length };
}

const transfer = (from: Hex, value: string, nonce: Hex = `0x${"2".repeat(64)}`) => ({
	from,
	to: market,
	value,
	validAfter: "0",
	validBefore: "1300",
	nonce,
});

function proposeSale(seller: Hex, probs = [7_000, 3_000]) {
	const commitHash = hashForecast({ roundId: 1n, seller, probs, salt });
	const nonce = commitNonce({
		chainId: 84532,
		market,
		roundId: 1n,
		commitHash,
		price: 1_000_000n,
		collateral: 1_600_000n,
	});
	return {
		state: "sign",
		orderId: "sale-1",
		assets: ["ETH", "SOL"],
		envelope: { probs, salt, commitHash },
		typedData: { message: transfer(seller, "1600000", nonce) },
	};
}

it("sells once, buys once and stops asking when both are paid", async () => {
	const { start, server, count, lines } = setUp();
	const step = start();
	await step();
	await step();
	expect([count("sign_sale"), count("sign_purchase")]).toEqual([1, 1]);
	server.now = START;
	server.isPaid = true;
	await step();
	expect(lines.at(-1)).toContain("the buyer got 1.3 USDC back (+0.3)");
	const asked = count("prepare_claim");
	await step();
	expect(count("prepare_claim")).toBe(asked);
});

it("sends the same signature again after a lost answer and a restart", async () => {
	let isLost = true;
	const { start, calls, count } = setUp({
		send_sale: () => {
			if (isLost) throw new Error("the connection was closed");
			return { state: "done", entry, txHash: "0xsale" };
		},
	});
	await start()();
	isLost = false;
	await start()();
	const sent = calls.filter(({ name }) => name === "send_sale").map(({ input }) => input);
	expect(sent).toHaveLength(2);
	expect(sent[1]).toEqual(sent[0]);
	expect(count("sign_sale")).toBe(1);
});

it.each([
	["sale", "send_sale", "sign_sale"],
	["purchase", "send_purchase", "sign_purchase"],
])("signs a failed %s again only when the old signature has ended", async (_, send, sign) => {
	let fails = true;
	const { start, server, count } = setUp({
		[send]: () => (fails ? { state: "failed", reason: "expired" } : { state: "done", entry, txHash: "0x1" }),
	});
	const step = start();
	await step();
	server.now = 1_350;
	await start()();
	expect(count(sign)).toBe(1);
	server.now = 1_360;
	await step();
	fails = false;
	await step();
	expect(count(sign)).toBe(2);
});

it("does not believe the server that a signature has expired", async () => {
	const { start, count } = setUp({
		send_purchase: () => {
			throw new ToolError("payments.expired", "The signature has expired");
		},
	});
	const step = start();
	for (let pass = 0; pass < 5; pass += 1) await step();
	expect(count("sign_purchase")).toBe(1);
});

it("pays nothing more when the money has left without a copy, and still waits for the seller's payout", async () => {
	const { start, server, count, lines } = setUp({ send_purchase: () => ({ state: "failed", reason: "intercepted" }) });
	const step = start();
	await step();
	server.now = 1_500;
	await step();
	expect(count("sign_purchase")).toBe(1);
	server.now = START;
	server.isPaid = true;
	await step();
	expect(lines.at(-1)).toContain("finished. The seller got 1.3 USDC back");
});

it.each([
	["1000000", 1],
	["20000000", 0],
])("finds an entry made on another computer, and at a price of %s signs %i purchases", async (price, purchases) => {
	const { start, count } = setUp({
		sign_sale: () => {
			throw new ToolError("envelopes.already_committed", "There is one already");
		},
		get_round: () => ({ entries: [{ entry, seller: sellerOf(), price }] }),
		sign_purchase: ({ buyer }) => ({ state: "sign", orderId: "buy-1", typedData: { message: transfer(buyer, price) } }),
	});
	const step = start();
	await step();
	await step();
	expect(count("send_purchase")).toBe(purchases);
});

it("opens the forecast and compares it with the sold one", async () => {
	const probs = [7_000, 3_000];
	const { start, server, lines } = setUp({
		get_forecast: ({ signature }) =>
			signature
				? { state: "open", proof: { probs, salt, commitHash: hashForecast({ roundId: 1n, seller: sellerOf(), probs, salt }) } }
				: { state: "sign", expiresAt: START + 240 },
	});
	const step = start();
	await step();
	server.now = START;
	await step();
	expect(lines.at(-1)).toContain("it is the one that was sold");
});

it("signs nothing while the clock of the computer is wrong", async () => {
	const { start, server, count } = setUp();
	server.clockError = -31;
	const step = start();
	await expect(step()).rejects.toThrow("differs from the blockchain by -31 seconds");
	expect(count("sign_sale")).toBe(0);
	server.clockError = 0;
	await step();
	expect(count("sign_sale")).toBe(1);
});

it("does not sell again in a round whose file is broken", async () => {
	const { start, count } = setUp();
	writeFileSync(join(folder, `84532-${market}-1.json`), "{");
	await start()();
	expect(count("sign_sale")).toBe(0);
});

it("still waits for the payout after it refused to sign a purchase", async () => {
	const { start, server, lines } = setUp({
		sign_purchase: ({ buyer }) => ({ state: "sign", orderId: "buy-1", typedData: { message: transfer(buyer, "2000000") } }),
	});
	const step = start();
	await step();
	server.now = START;
	server.isPaid = true;
	await step();
	expect(lines.at(-1)).toContain("finished. The seller got 1.3 USDC back");
});

it("says so when it skips a round", async () => {
	const { start, server, lines } = setUp();
	server.now = START - 60;
	const step = start();
	await step();
	await step();
	expect(lines).toEqual(["round 1: skipped, too little time is left before its start"]);
});

const wrongSales: [string, (seller: Hex) => Answer][] = [
	["another forecast", (seller) => proposeSale(seller, [3_000, 7_000])],
	["swapped assets", (seller) => ({ ...proposeSale(seller), assets: ["SOL", "ETH"] })],
	["another payee", (seller) => changeMessage(proposeSale(seller), { to: `0x${"d".repeat(40)}` })],
	["a signature that lives for long", (seller) => changeMessage(proposeSale(seller), { validBefore: "1900" })],
	["another amount", (seller) => changeMessage(proposeSale(seller), { value: "16000000" })],
	["a nonce of another sale", (seller) => changeMessage(proposeSale(seller), { nonce: `0xcd71e99d1542f232${"0".repeat(48)}` })],
];

it.each(wrongSales)("does not sign a sale with %s", async (_, propose) => {
	const { start, count, lines } = setUp({ sign_sale: ({ seller }) => propose(seller) });
	const step = start();
	await step();
	await step();
	expect([count("sign_sale"), count("send_sale")]).toEqual([1, 0]);
	expect(lines[0]).toContain("the server proposed something else to sign");
});

it.each([
	["a nonce of a sale", { nonce: `0xcd71e99d1542f232${"0".repeat(48)}` }],
	["another amount", { value: "2000000" }],
	["a signature that lives for long", { validBefore: "1900" }],
	["another payee", { to: `0x${"d".repeat(40)}` }],
])("does not sign a purchase with %s", async (_, change) => {
	const { start, count } = setUp({
		sign_purchase: ({ buyer }) => changeMessage({ state: "sign", orderId: "buy-1", typedData: { message: transfer(buyer, "1000000") } }, change),
	});
	await start()();
	expect([count("sign_purchase"), count("send_purchase")]).toEqual([1, 0]);
});

it("keeps the forecasts and signatures readable only for their owner, and out of the log", async () => {
	// On Windows the records inherit the private data directory's ACL. Mirror that setup in the temporary folder.
	const windows = process.platform === "win32";
	const sid = windows ? execFileSync("whoami.exe", ["/user", "/fo", "csv", "/nh"], { encoding: "utf8" })
		.match(/S-1-[0-9-]+/)?.[0] : undefined;
	if (windows) {
		if (!sid) throw new Error("Cannot identify the Windows user");
		execFileSync("icacls.exe", [folder, "/inheritance:r", "/grant:r", `*${sid}:(OI)(CI)F`, "*S-1-5-18:(OI)(CI)F"]);
	}
	const { start, calls, lines } = setUp();
	await start()();
	const [file] = readdirSync(folder);
	const path = join(folder, String(file));
	if (windows) {
		const granted = execFileSync("powershell.exe", [
			"-NoProfile", "-NonInteractive", "-Command",
			"(Get-Acl -LiteralPath $env:RECORD_PATH).GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]) | " +
			"Where-Object AccessControlType -eq 'Allow' | ForEach-Object { $_.IdentityReference.Value }",
		], { encoding: "utf8", env: { ...process.env, RECORD_PATH: path } });
		expect(granted.trim().split(/\s+/).sort()).toEqual([sid, "S-1-5-18"].sort());
	} else {
		expect(statSync(path).mode & 0o777).toBe(0o600);
	}
	const log = lines.join("\n");
	for (const { input } of calls) if (input.signature) expect(log).not.toContain(input.signature);
	expect(log).not.toContain(salt);
	expect(log).not.toContain("7000");
}, 30_000);

function changeMessage(answer: { typedData: { message: object } } & Answer, change: object): Answer {
	return { ...answer, typedData: { message: { ...answer.typedData.message, ...change } } };
}
