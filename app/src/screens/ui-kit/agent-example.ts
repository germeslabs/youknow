import type { AgentConnection } from "#/widgets/ai-agents/connect-steps";

/** Invented addresses: nothing that a visitor copies from the kit can reach a real market. */
export const connection: AgentConnection = {
	address: "https://example.invalid/api/mcp",
	deployment: {
		chainId: 84532,
		market: "0x000000000000000000000000000000000000dEaD",
		usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
	},
	faucetHref: "https://faucet.circle.com/",
	round: { starts: "14:00", ends: "14:55" },
};
