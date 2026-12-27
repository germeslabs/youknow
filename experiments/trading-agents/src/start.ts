import { once } from "node:events";
import { createServer } from "node:net";

// Windows releases this pipe automatically when the process exits.
const guard = createServer((client) => client.end());
async function start() {
	try {
		guard.listen(String.raw`\\.\pipe\youknow-agents-base-sepolia-84532`);
		await once(guard, "listening");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
		console.log("The agents already run. Look for an open YouKnow window.");
		return;
	}
	try {
		const { activeGroups, clockOK, matchingMarket } = await import("./check");
		if (!clockOK || !matchingMarket) {
			console.log("Not started. Check the clock of this computer and the address of the market.");
			return;
		}
		if (!activeGroups.length) {
			console.log("\nPut test USDC on all five wallets of any one group.");
			console.log("Open https://faucet.circle.com/ and choose USDC, Base Sepolia.");
			console.log("The addresses are in the output of npm run wallets. No trade was made.");
			return;
		}
		console.log("Trading on Base Sepolia. Stop with Ctrl+C.");
		await import("./crowd");
	} finally {
		guard.close();
	}
}
await start();
