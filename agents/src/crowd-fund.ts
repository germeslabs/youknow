import { deployments } from "@youknow/shared";
import { createPublicClient, createWalletClient, erc20Abi, formatUnits, http, parseUnits } from "viem";
import { baseSepolia } from "viem/chains";
import { newMembers } from "./crowd-members";
import { readWallet } from "./wallet";

/**
 * Fills the new wallets up to 4 test USDC each, from the first seller and the first buyer, whichever has more. A person
 * starts it. A repeat sends only what is missing.
 */
const TARGET = parseUnits("4", 6);
const usdc = deployments.current?.usdc;
if (deployments.current?.chainId !== baseSepolia.id || !usdc) throw new Error("The current market is not on Base Sepolia");
const chain = createPublicClient({ chain: baseSepolia, transport: http() });
const balanceOf = (address: `0x${string}`) =>
	chain.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [address] });
const sources = [readWallet("SELLER_PRIVATE_KEY"), readWallet("BUYER_PRIVATE_KEY")];

for (const name of newMembers) {
	const { address: to } = readWallet(`${name}_PRIVATE_KEY`);
	const missing = TARGET - (await balanceOf(to));
	if (missing <= 0n) {
		process.stdout.write(`${name} has enough\n`);
		continue;
	}
	const balances = await Promise.all(sources.map(({ address }) => balanceOf(address)));
	const from = sources[(balances[0] ?? 0n) >= (balances[1] ?? 0n) ? 0 : 1];
	if (!from) throw new Error("There is no source");
	const wallet = createWalletClient({ account: from, chain: baseSepolia, transport: http() });
	const call = { address: usdc, abi: erc20Abi, functionName: "transfer", args: [to, missing] } as const;
	await chain.simulateContract({ ...call, account: from });
	const hash = await wallet.writeContract(call);
	const { status } = await chain.waitForTransactionReceipt({ hash, confirmations: 2 });
	if (status !== "success") throw new Error(`The transfer to ${name} reverted: ${hash}`);
	process.stdout.write(`${name}: ${formatUnits(missing, 6)} USDC from ${from.address}, ${hash}\n`);
}
