import { AskAgent, ConnectAgent } from "#/widgets/ai-agents/connect-agent";
import { ConnectSteps } from "#/widgets/ai-agents/connect-steps";
import { Button } from "@/components/ui/button";
import { Heading } from "@/components/ui/heading";
import { connection } from "./agent-example";
import { Example } from "./example";
import { forecastForAgent } from "./forecast-example-data";
import { UiKitPage } from "./ui-kit-page";

const steps = [1, 2, 3] as const;

function AiAgentsScreen() {
	return (
		<UiKitPage
			title="AI agents"
			description="Demo only. Replace the example addresses before using any command or message."
		>
			<div className="grid min-w-0 gap-6 py-5">
				<Example number="01" title="Connect an agent">
					<div className="flex flex-wrap items-center gap-3">
						<ConnectAgent connection={connection}>
							<Button>Connect an agent</Button>
						</ConnectAgent>
						<ConnectAgent connection={connection} toSell>
							<Button variant="outline">Let it sell its own forecast</Button>
						</ConnectAgent>
						<div>
							<AskAgent connection={connection} forecast={forecastForAgent} />
						</div>
					</div>
				</Example>
				<Example number="02" title="Its three steps">
					<ul className="grid min-w-0 items-start gap-6 lg:grid-cols-2 2xl:grid-cols-3">
						{steps.map((step) => (
							// A picture of the window. The real one opens with the buttons above.
							<li
								key={step}
								inert
								className="grid min-w-0 gap-4 rounded-[10px] border border-line bg-white p-5 md:p-[26px]"
							>
								<Heading level={3} className="text-2xl">
									Connect an agent
								</Heading>
								<ConnectSteps connection={connection} initialStep={step} />
							</li>
						))}
					</ul>
				</Example>
			</div>
		</UiKitPage>
	);
}

export { AiAgentsScreen };
