import { AgentMessage } from "#/widgets/ai-agents/agent-message";
import { AgentSetup } from "#/widgets/ai-agents/agent-setup";
import { Alert } from "@/components/ui/alert";
import { Example } from "./example";
import { UiKitPage } from "./ui-kit-page";

const address = "https://example.invalid/api/mcp";
const deployment = {
	chainId: 84532,
	market: "0x000000000000000000000000000000000000dEaD",
	usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
} as const;

function AiAgentsScreen() {
	return (
		<UiKitPage
			title="AI agents"
			description="Demo only. Replace the example addresses before using any command or message."
		>
			<div className="mx-auto grid w-full min-w-0 max-w-[600px] gap-6">
				<Example number="01" title="Connect your agent">
					<AgentSetup address={address} />
				</Example>
				<Alert tone="warning" title="Use a separate wallet">
					Give your agent only a small amount. It can spend or lose everything
					in that wallet.
				</Alert>
				<Example number="02" title="Send a message">
					<AgentMessage
						address={address}
						deployment={deployment}
						intent="buy"
					/>
					<AgentMessage
						address={address}
						deployment={deployment}
						intent="sell"
					/>
				</Example>
			</div>
		</UiKitPage>
	);
}

export { AiAgentsScreen };
