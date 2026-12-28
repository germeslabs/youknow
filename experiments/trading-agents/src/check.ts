import { createPublicClient, erc20Abi, formatUnits, http } from "viem";
import { baseSepolia } from "viem/chains";
import { createMcpClient } from "./mcp-client";
import { deployments } from "./shared/index";
import { ourBuyers, ourSellers } from "./wallet";
import { groups, readyGroups } from "./members";

/** Shows whether everything is ready. Only reads. */
const usdc = deployments.current?.usdc;
if (deployments.current?.chainId !== baseSepolia.id || !usdc) throw new Error("The current market is not on Base Sepolia");
const print = (text: string) => process.stdout.write(`${text}\n`);

const chain = createPublicClient({ chain: baseSepolia, transport: http("https://base-sepolia-rpc.publicnode.com") });
const members = [...ourSellers(), ...ourBuyers()];
const funded = new Set<string>();
if (members.length === 0) print("There are no wallets yet. Run: npm run wallets");
for (const group of groups) {
	print(`Group ${group.id}`);
	await Promise.all([...group.sellers, ...group.buyers].map(async name => {
		const member = members.find(m => m.name === name);
		if (!member) return;
		const address = member.account.address;
		const balance = await chain.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [address] });
		if (balance > 0n) funded.add(name);
		print(`${name} ${address}: ${formatUnits(balance, 6)} USDC${balance < 1_000_000n ? "  <- top up" : ""}`);
	}));
}
export const activeGroups = readyGroups(funded);
print(`Ready groups: ${activeGroups.map(group => group.id).join(", ") || "none"}`);

const callTool = createMcpClient(process.env.MCP_URL ?? "https://app.youknow.markets/api/mcp");
const { rounds, now } = (await callTool("list_rounds", { phase: "open" })) as {
	rounds: { round: string; kind: string; start: number }[];
	now: number;
};
const difference = Math.round(Date.now() / 1_000 - now);
export const clockOK = Math.abs(difference) <= 25;
export const matchingMarket = rounds.length === 0 || rounds.some(({ round }) =>
	round.startsWith(`${baseSepolia.id}/${deployments.current?.market}/`),
);
print(`Clock: ${Math.abs(difference) <= 25 ? "fine" : `wrong by ${difference} seconds, turn on automatic time`}`);
print(rounds.length ? "Open rounds:" : "There are no open rounds now, so there is nothing to trade");
for (const { round, kind, start } of rounds) {
	print(`  ${round.split("/")[2]} (${kind}), starts at ${new Date(start * 1_000).toLocaleString()}`);
}
