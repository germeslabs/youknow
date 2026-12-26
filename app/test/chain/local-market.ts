import { fork } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { type Deployment, youKnowMarketAbis } from "@youknow/shared";
import {
	type Abi,
	createTestClient,
	http,
	publicActions,
	walletActions,
} from "viem";
import { baseSepolia } from "viem/chains";
import { createApplication } from "#/composition/create-application";
import { createChainClient } from "#/platform/chain/client";
import { generateId } from "#/platform/runtime/generate-id";
import { generateSalt } from "#/platform/runtime/generate-salt";
import { systemClock } from "#/platform/runtime/system-clock";
import { createSqliteDatabase } from "#/platform/sqlite/client";

type Hex = `0x${string}`;
type Served = { url: string; organizer: Hex; deployment: Deployment };

const workerFolder = fileURLToPath(
	new URL("../../../worker/", import.meta.url),
);

/**
 * The real application next to the real worker: one database file, one Anvil node, the real market contract. Only the
 * token and the price source are test contracts. Needs Foundry and `forge build` in `contracts/`.
 */
export async function startLocalMarket() {
	const folder = mkdtempSync(join(tmpdir(), "youknow-chain-"));
	const sqlitePath = join(folder, "app.sqlite");
	const worker = fork("test/chain/serve.ts", [sqlitePath], {
		cwd: workerFolder,
		execArgv: ["--import", "tsx"],
		silent: true,
	});
	let log = "";
	const keep = (chunk: Buffer) => {
		log += chunk;
	};
	worker.stdout?.on("data", keep);
	worker.stderr?.on("data", keep);
	const exited = new Promise<void>((resolve) =>
		worker.once("exit", () => resolve()),
	);
	const { url, organizer, deployment } = await Promise.race([
		new Promise<Served>((resolve) => worker.once("message", resolve as never)),
		exited.then(() => {
			throw new Error(`The worker did not start:\n${log}`);
		}),
	]);

	const db = createSqliteDatabase(sqlitePath);
	const application = createApplication({
		db,
		chain: createChainClient(url),
		deployments: { all: [deployment], current: deployment },
		generateSalt,
		generateId,
		clock: systemClock,
		sleep: (ms) => sleep(ms),
	});

	// Anvil itself signs for its test accounts, so no key is needed here.
	const node = createTestClient({
		mode: "anvil",
		chain: baseSepolia,
		account: organizer,
		transport: http(url, { retryCount: 0 }),
		pollingInterval: 50,
		cacheTime: 0,
	})
		.extend(publicActions)
		.extend(walletActions);
	const confirm = async (hash: Hex) => {
		const receipt = await node.waitForTransactionReceipt({ hash });
		if (receipt.status !== "success") throw new Error("A transaction reverted");
		return receipt;
	};
	const contracts = {
		market: { address: deployment.market, abi: youKnowMarketAbis[1] as Abi },
		usdc: { address: deployment.usdc, abi: artifact("MockUSDC").abi },
		prices: {
			address: deployment.priceSource,
			abi: artifact("MockPriceSource").abi,
		},
	};

	return {
		application,
		deployment,
		db,
		/** Everything the worker has logged. */
		log: () => log,
		now: async () => (await node.getBlock()).timestamp,
		moveTo: async (timestamp: bigint) => {
			await node.setNextBlockTimestamp({ timestamp });
			await node.mine({ blocks: 1 });
		},
		/** Calls a contract from the organizer's account. */
		send: async (
			contract: keyof typeof contracts,
			functionName: string,
			args: readonly unknown[],
		) => {
			const call = { ...contracts[contract], functionName, args };
			await confirm(await node.writeContract(call));
		},
		balanceOf: (account: Hex) =>
			node.readContract({
				...contracts.usdc,
				functionName: "balanceOf",
				args: [account],
			}) as Promise<bigint>,
		/** A wallet that is a contract: its owner's key signs for it. */
		deploySmartWallet: async (owner: Hex): Promise<Hex> => {
			const { abi, bytecode } = artifact("MockSmartWallet");
			const hash = await node.deployContract({ abi, bytecode, args: [owner] });
			const { contractAddress } = await confirm(hash);
			if (!contractAddress) throw new Error("The wallet was not deployed");
			return contractAddress.toLowerCase() as Hex;
		},
		/** The node goes on without the worker. */
		stopWorker: () =>
			new Promise<void>((resolve) => {
				worker.once("message", () => resolve());
				worker.send("stop");
			}),
		stop: async () => {
			db.close();
			if (worker.connected) worker.disconnect();
			await exited;
			rmSync(folder, { recursive: true });
		},
	};
}

export type LocalMarket = Awaited<ReturnType<typeof startLocalMarket>>;

function artifact(name: string): { abi: Abi; bytecode: Hex } {
	const file = new URL(
		`../../../contracts/out/${name}.sol/${name}.json`,
		import.meta.url,
	);
	if (!existsSync(file))
		throw new Error("run `forge build` in contracts/ first");
	const { abi, bytecode } = JSON.parse(readFileSync(file, "utf8"));
	return { abi, bytecode: bytecode.object };
}
