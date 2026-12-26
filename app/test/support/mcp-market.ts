import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
	type Deployment,
	feeds,
	hashForecast,
	youKnowMarketAbis,
} from "@youknow/shared";
import { openDatabase } from "@youknow/shared/db";
import {
	createPublicClient,
	custom,
	decodeFunctionData,
	encodeFunctionResult,
	erc20Abi,
	type Hex,
	multicall3Abi,
	numberToHex,
	parseAbi,
	zeroHash,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { createApplication } from "#/composition/create-application";
import { createMcpMarket } from "#/composition/mcp";
import { createMcpEndpoint } from "#/features/mcp/api/endpoint";
import type { ChainClient } from "#/platform/chain/client";
import { generateId } from "#/platform/runtime/generate-id";
import { generateSalt } from "#/platform/runtime/generate-salt";

const address = (digit: string) => `0x${digit.repeat(40)}` as const;
const marketAbi = youKnowMarketAbis[1];
const usdcAbi = [
	...erc20Abi,
	...parseAbi([
		"function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
	]),
];

export const START = 10_000n;
export const deployment: Deployment = {
	chainId: 84532,
	market: address("a"),
	abi: 1,
	deployBlock: 1,
	usdc: address("b"),
	priceSource: address("c"),
};
export const round = `84532/${deployment.market}/1`;
export const entry = `84532/${deployment.market}/5`;

/** The private keys 1 and 2, which everybody knows. */
export const [agent, stranger] = ["1", "2"].map((key) =>
	privateKeyToAccount(`0x${key.padStart(64, "0")}`),
) as [
	ReturnType<typeof privateKeyToAccount>,
	ReturnType<typeof privateKeyToAccount>,
];

/** The forecast behind entry 5. */
export const sold = {
	chainId: 84532,
	market: deployment.market,
	roundId: 1n,
	seller: address("e"),
	probs: [6200, 4900, 3800],
	salt: `0x${"5a17".repeat(16)}` as Hex,
};

/**
 * The whole application with a real database and real signatures, behind a real MCP client. Only the node and the
 * worker are fakes: `chain` is what the contract says, and `finish` does what the worker does with queued payments.
 */
export async function startMarket() {
	const chain = {
		now: 5_000n,
		buyers: new Set<string>(),
		entryOf: new Map<string, bigint>(),
		balance: 10_000_000n,
		/** What the contract would pay for any claim now. */
		claimable: [false, 0n] as [boolean, bigint],
		/** Whether the contract has already paid every claim. */
		isPaid: false,
		price: 1_000_000n,
		isSilent: false,
		/** Only the server that reads the market is down. */
		isMarketSilent: false,
		/** A reorganization took entry 5 away. */
		isEntryGone: false,
		/** The same reorganization put another forecast behind entry 5. */
		commitHash: hashForecast(sold),
	};
	const readMarket = (data: Hex) => {
		if (chain.isMarketSilent) throw new Error("The node is down");
		const { functionName, args } = decodeFunctionData({ abi: marketAbi, data });
		const encode = (result: unknown) =>
			encodeFunctionResult({ abi: marketAbi, functionName, result } as never);
		switch (functionName) {
			case "getRound":
				return encode({
					start: START,
					end: START + 3300n,
					revealWindow: 3600n,
					voidDelay: 21_600n,
					settledAt: 0n,
					status: args[0] === 1n ? 1 : 0,
					outcomes: 0,
					benchmark: zeroHash,
					assets: feeds.slice(0, 3).map((feed) => feed.id),
				});
			case "getEntry": {
				const owner = [...chain.entryOf].find(([, id]) => id === args[0]);
				return encode({
					seller: (owner?.[0] as Hex | undefined) ?? sold.seller,
					roundId: 1n,
					status: args[0] === 5n && !chain.isEntryGone ? 1 : 0,
					payoutClaimed: chain.isPaid,
					commitHash: chain.commitHash,
					price: chain.price,
					collateral: 4_800_000n,
					sold: 0n,
					score: 0n,
				});
			}
			case "claimableRefund":
			case "claimablePayout":
				return encode(chain.claimable);
			case "maxCopies":
				return encode(3n);
			case "entryIdOf":
				return encode(chain.entryOf.get(args[1].toLowerCase()) ?? 0n);
			case "purchaseOf":
				if (chain.isPaid) return encode(2);
				return encode(chain.buyers.has(args[1].toLowerCase()) ? 1 : 0);
			default:
				throw new Error(`The fake node has no ${functionName}`);
		}
	};
	const readUsdc = (data: Hex) => {
		const { functionName } = decodeFunctionData({ abi: usdcAbi, data });
		return functionName === "balanceOf"
			? numberToHex(chain.balance, { size: 32 })
			: numberToHex(0, { size: 32 });
	};
	const readMany = (data: Hex) => {
		const { args } = decodeFunctionData({ abi: multicall3Abi, data });
		return encodeFunctionResult({
			abi: multicall3Abi,
			functionName: "aggregate3",
			result: (args[0] as readonly { callData: Hex }[]).map((call) => ({
				success: true,
				returnData: readMarket(call.callData),
			})),
		});
	};
	const client = createPublicClient({
		chain: baseSepolia,
		transport: custom({
			request: async ({ method, params }) => {
				if (chain.isSilent) throw new Error("The node is down");
				if (method === "eth_getBlockByNumber")
					return {
						timestamp: numberToHex(chain.now),
						number: "0x1",
						transactions: [],
					};
				if (method === "eth_getCode") return "0x";
				const { to, data } = params[0];
				switch (to.toLowerCase()) {
					case deployment.usdc:
						return readUsdc(data);
					case deployment.market:
						return readMarket(data);
					default:
						return readMany(data);
				}
			},
		}),
	}) as unknown as ChainClient;

	const db = openDatabase();
	db.prepare(
		"INSERT INTO worker_status VALUES ('payments_ready', NULL, ?)",
	).run(0);
	const envelopes = () => db.prepare("SELECT * FROM envelopes").all();
	const payments = () => db.prepare("SELECT * FROM payments").all();
	let block = 0;
	/** Stores an event like the worker does: integers are decimal strings. */
	const addEvent = (
		name: string,
		entryId: string | null,
		data: object,
		account: string | null = null,
	) => {
		block++;
		db.prepare(
			"INSERT INTO events VALUES (84532, ?, ?, 0, ?, 0, ?, '1', ?, ?, ?)",
		).run(
			deployment.market,
			block,
			`0x${block}`,
			name,
			entryId,
			account,
			JSON.stringify(data),
		);
	};
	const catchUp = (time: bigint) =>
		db
			.prepare("INSERT OR REPLACE INTO cursors VALUES (84532, ?, 1, ?)")
			.run(deployment.market, Number(time));
	const application = createApplication({
		db,
		chain: client,
		deployments: { all: [deployment], current: deployment },
		generateSalt,
		generateId,
		clock: { now: () => new Date(0) },
		sleep: async () => {},
	});
	const handle = createMcpEndpoint(createMcpMarket(() => application));
	const caller = { address: "203.0.113.1" };
	const mcp = new Client({ name: "agent", version: "1" });
	await mcp.connect(
		new StreamableHTTPClientTransport(new URL("http://localhost/api/mcp"), {
			fetch: (input, init) => {
				const request = new Request(input, init);
				request.headers.set("x-forwarded-for", caller.address);
				return handle(request);
			},
		}),
	);

	return {
		chain,
		/** Its address can be changed to call from another computer. */
		caller,
		application,
		addEvent,
		catchUp,
		envelopes,
		pausePayments: () => {
			db.exec("DELETE FROM worker_status");
		},
		payments,
		/** The answer of a tool, or `{ error }`. */
		call: async (name: string, args: Record<string, unknown>) => {
			const result = await mcp.callTool({ name, arguments: args });
			const [content] = result.content;
			const text = content?.type === "text" ? content.text : "";
			if (!result.isError) return result.structuredContent as never;
			try {
				return JSON.parse(text);
			} catch {
				return { error: { code: "input", message: text } };
			}
		},
		finish: (state: "done" | "failed", entryId: string, reason?: string) => {
			db.prepare(
				"UPDATE payments SET state = ?, entry_id = ?, tx_hash = ?, reason = ?",
			).run(state, entryId, `0x${"7".repeat(64)}`, reason ?? null);
		},
	};
}
