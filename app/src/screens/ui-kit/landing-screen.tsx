import { example, stakes } from "#/screens/start/example";
import { ExampleNote } from "#/screens/start/example-note";
import { ConnectAgent } from "#/widgets/ai-agents/connect-agent";
import { StakeSlider } from "#/widgets/banknotes/stake-slider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Code } from "@/components/ui/code";
import { KeyValueList } from "@/components/ui/key-value-list";
import { Link } from "@/components/ui/link";
import { SectionHeader } from "@/components/ui/section-header";
import { mcpAddress } from "@/lib/site";
import { cn } from "@/lib/utils";
import { AgentWalkthrough, NotePreview } from "./landing-examples";
import { UiKitPage } from "./ui-kit-page";

export function LandingScreen() {
	return (
		<UiKitPage
			title="Landing"
			description="The components behind the start page."
		>
			<div className="flex justify-between gap-3">
				<Link href="/ui-kit">All components</Link>
				<Link href="/">Start page</Link>
			</div>
			<section className="grid min-w-0 gap-6">
				<SectionHeader
					layout="split"
					title="Banknote"
					description="Change the state to see when the forecast and its coupons appear. The engraving is decorative. All amounts are text."
				/>
				<NotePreview>
					<ExampleNote />
				</NotePreview>
			</section>
			<section className="mt-8 grid min-w-0 gap-6">
				<SectionHeader
					layout="split"
					title="Confidence"
					description="Move the slider to change the risk. The paper changes at 65% and 75%. The area of the engraving tracks the payment."
				/>
				<div className="grid grid-cols-3 gap-2 text-center text-sm font-medium">
					{[
						["bg-paper-sand", "Sand", "51–64%"],
						["bg-paper-lilac", "Lilac", "65–74%"],
						["bg-paper-mint", "Mint", "75–80%"],
					].map(([color, label, range]) => (
						<div key={label} className={cn(color, "rounded-lg py-3 px-1")}>
							{label}
							<span className="block">{range}</span>
						</div>
					))}
				</div>
				<StakeSlider price={example.price} stakes={stakes} />
			</section>
			<section className="mt-8 mb-6 grid min-w-0 gap-6">
				<SectionHeader
					layout="split"
					title="Agent setup"
					description="Both dialogs use the same six choices and commands. Only the guided example includes a wallet checklist and a sample task."
				/>
				<Card size="roomy">
					<div className="flex flex-wrap gap-3">
						<ConnectAgent address={mcpAddress}>
							<Button>Connect your agent</Button>
						</ConnectAgent>
						<AgentWalkthrough />
					</div>
					<KeyValueList
						layout="rows"
						renderLabel={(name) => <Code>{name}</Code>}
						items={[
							{
								label: "DialogContent",
								value:
									"A 540 px window on larger screens and a sheet on phones.",
							},
							{
								label: "AgentSelector",
								value: "Choose one agent with a pointer or the arrow keys.",
							},
							{
								label: "CodeBlock",
								value: "Copy the command or address for that agent.",
							},
						]}
					/>
				</Card>
			</section>
		</UiKitPage>
	);
}
