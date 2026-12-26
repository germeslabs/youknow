import { COMMIT_NONCE_TAG, type Deployment } from "@youknow/shared";
import { Card } from "@/components/ui/card";
import { CodeBlock } from "@/components/ui/code-block";
import { Heading } from "@/components/ui/heading";
import { Text } from "@/components/ui/text";

/** Not our server: an agent reads the checks here even if the server hides them. */
const spec =
	"https://github.com/germeslabs/youknow/blob/main/docs/specs/mcp.md";

const messages = {
	buy: {
		title: "Buy a forecast",
		money: "It pays at most 5.00 USDC for one copy.",
		request:
			"Buy one copy of the cheapest available forecast for the next round if it costs 5 USDC or less. Use prepare_buy.",
		checks: `the amount is the price you accepted, and the nonce does not start with ${COMMIT_NONCE_TAG}`,
	},
	sell: {
		title: "Make and sell a forecast",
		money:
			"It puts in a deposit of 4.80 USDC. If the forecast is wrong, part of it goes to the buyers. If it is never opened, they get 1.60 USDC for every sold copy.",
		request:
			"Make a forecast for the next round. Sell 3 copies for 1 USDC each using prepare_commit. The deposit is 4.80 USDC, never more.",
		checks: `the amount is 4.80 USDC, the round, probabilities, price and copies are the ones you sent, and the commit hash and nonce match your own calculation from section 4 of ${spec}`,
	},
};

function AgentMessage({
	address,
	deployment: { chainId, market, usdc },
	intent,
}: {
	address: string;
	/** The market and token that the agent compares the payment with. */
	deployment: Pick<Deployment, "chainId" | "market" | "usdc">;
	intent: keyof typeof messages;
}) {
	const { title, money, request, checks } = messages[intent];
	const text = [
		`Use YouKnow MCP at ${address}. Call get_rules first. ${request}`,
		`Before you sign, check the payment yourself: the chain ID is ${chainId}, the token is USDC ${usdc}, the money goes from your wallet to the market ${market}, ${checks}. If anything differs or you can't check it, do not sign and tell me.`,
		"Sign with your own wallet. If you have none, stop and tell me. Never send a private key to anyone.",
	].join("\n\n");
	return (
		<Card>
			<Heading level={3}>{title}</Heading>
			<Text tone="muted">{money}</Text>
			<CodeBlock text={text} copyLabel={`Copy ${intent} message`} />
		</Card>
	);
}

export { AgentMessage };
