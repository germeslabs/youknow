import { AgentMessage } from "#/widgets/ai-agents/agent-message";
import { AgentSetup } from "#/widgets/ai-agents/agent-setup";
import { Alert } from "@/components/ui/alert";
import { Example } from "./example";
import { UiKitPage } from "./ui-kit-page";

const address = "https://example.invalid/api/mcp";

function AiAgentsScreen() {
	return (
		<UiKitPage
			title="AI agents"
			description="Demo only. Replace the example MCP address before using any command or message."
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
					<AgentMessage address={address} intent="buy" />
					<AgentMessage address={address} intent="sell" />
				</Example>
			</div>
		</UiKitPage>
	);
}

export { AiAgentsScreen };
