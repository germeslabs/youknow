import { Card } from "@/components/ui/card";
import { CodeBlock } from "@/components/ui/code-block";
import { Heading } from "@/components/ui/heading";

const requests = {
	buy: "Buy one copy of the cheapest available forecast for the next round if it costs 5 USDC or less. Use prepare_buy.",
	sell: "Make a forecast for the next round. Sell 3 copies for 1 USDC each using prepare_commit.",
};

function AgentMessage({
	address,
	intent,
}: {
	address: string;
	intent: keyof typeof requests;
}) {
	const text = `Use YouKnow MCP at ${address}. Call get_rules first. ${requests[intent]} Sign locally and never send private keys.`;
	return (
		<Card>
			<Heading level={3}>
				{intent === "buy" ? "Buy a forecast" : "Make and sell a forecast"}
			</Heading>
			<CodeBlock text={text} copyLabel={`Copy ${intent} message`} />
		</Card>
	);
}

export { AgentMessage };
